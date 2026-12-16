import express from "express";
import { ObjectId } from "mongodb";
import { getDB } from "../config/db.js";
import stripe from "../config/stripe.js";
import { verifyToken } from "../middleware/verifyToken.js";
import { authorizeRoles } from "../middleware/authorize.js";

const router = express.Router();

router.get(
  "/status",
  verifyToken,
  authorizeRoles("vendor"),
  async (req, res) => {
    try {
      const db = getDB();

      const vendor = await db.collection("user").findOne(
        { _id: new ObjectId(req.user.id) },
        {
          projection: {
            subscriptionPlan: 1,
            subscriptionExpiresAt: 1,
            stripeSubscriptionId: 1,
            cancelAtPeriodEnd: 1,
          },
        },
      );

      if (!vendor) {
        return res.status(404).send({
          success: false,
          message: "Vendor not found.",
        });
      }

      const isPremium =
        vendor.subscriptionPlan === "premium" &&
        vendor.subscriptionExpiresAt &&
        new Date(vendor.subscriptionExpiresAt) > new Date();

      res.set("Cache-Control", "no-store, no-cache, must-revalidate, private");
      res.set("Pragma", "no-cache");
      res.set("Expires", "0");

      res.send({
        success: true,
        data: {
          plan: isPremium ? "premium" : "free",
          expiresAt: vendor.subscriptionExpiresAt,
          isPremium: Boolean(isPremium),
          cancelAtPeriodEnd: Boolean(vendor.cancelAtPeriodEnd),
        },
      });
    } catch (error) {
      console.error("Subscription status error:", error);
      res.status(500).send({
        success: false,
        message: "Could not fetch subscription status.",
      });
    }
  },
);

// Create Premium subscription checkout
router.post(
  "/checkout",
  verifyToken,
  authorizeRoles("vendor"),
  async (req, res) => {
    try {
      const db = getDB();

      const vendor = await db.collection("user").findOne({
        _id: new ObjectId(req.user.id),
      });

      if (!vendor) {
        return res.status(404).send({
          success: false,
          message: "Vendor not found.",
        });
      }

      const isPremium =
        vendor.subscriptionPlan === "premium" &&
        vendor.subscriptionExpiresAt &&
        new Date(vendor.subscriptionExpiresAt) > new Date();

      if (isPremium) {
        return res.status(409).send({
          success: false,
          message: "You already have an active Premium subscription.",
        });
      }

      const session = await stripe.checkout.sessions.create({
        mode: "subscription",

        line_items: [
          {
            price_data: {
              currency: "usd",
              unit_amount: 2500,
              recurring: {
                interval: "month",
              },
              product_data: {
                name: "PizzaHub Premium",
                description:
                  "Unlimited menu items, premium badge, and featured placement.",
              },
            },
            quantity: 1,
          },
        ],

        customer_email: vendor.email,

        client_reference_id: req.user.id,

        metadata: {
          userId: req.user.id,
        },

        subscription_data: {
          metadata: {
            userId: req.user.id,
          },
        },

        success_url: `${process.env.CLIENT_URL}/dashboard/vendor/subscription?success=true`,

        cancel_url: `${process.env.CLIENT_URL}/dashboard/vendor/subscription?cancelled=true`,
      });

      res.send({
        success: true,
        url: session.url,
      });
    } catch (error) {
      console.error("Subscription checkout error:", {
        message: error.message,
        type: error.type,
        code: error.code,
        statusCode: error.statusCode,
      });

      res.status(500).send({
        success: false,
        message: "Could not create subscription checkout.",
      });
    }
  },
);

// Schedule Premium subscription cancellation
router.post("/cancel",
  verifyToken,
  authorizeRoles("vendor"),
  async (req, res) => {
    try {
      const db = getDB();

      const vendor = await db.collection("user").findOne({
        _id: new ObjectId(req.user.id),
      });

      if (!vendor) {
        return res.status(404).send({
          success: false,
          message: "Vendor not found.",
        });
      }

      if (!vendor.stripeSubscriptionId) {
        return res.status(400).send({
          success: false,
          message: "No active Stripe subscription was found.",
        });
      }

      const subscription = await stripe.subscriptions.retrieve(
        vendor.stripeSubscriptionId,
      );

      if (subscription.cancel_at_period_end) {
        return res.send({
          success: true,
          message: "Your subscription is already scheduled for cancellation.",
          cancelAtPeriodEnd: true,
        });
      }

      if (!["active", "trialing"].includes(subscription.status)) {
        return res.status(409).send({
          success: false,
          message: "This subscription cannot be cancelled.",
        });
      }

      const updatedSubscription = await stripe.subscriptions.update(
        vendor.stripeSubscriptionId,
        {
          cancel_at_period_end: true,
        },
      );

      const expiresAt =
        updatedSubscription.current_period_end ||
        updatedSubscription.items?.data?.[0]?.current_period_end;

      await db.collection("user").updateOne(
        { _id: new ObjectId(req.user.id) },
        {
          $set: {
            cancelAtPeriodEnd: true,
            ...(expiresAt
              ? { subscriptionExpiresAt: new Date(expiresAt * 1000) }
              : {}),
          },
        },
      );

      res.send({
        success: true,
        message: "Your subscription cancellation has been scheduled.",
        cancelAtPeriodEnd: true,
        expiresAt: expiresAt ? new Date(expiresAt * 1000) : null,
      });
    } catch (error) {
      console.error("Subscription cancellation error:", error);

      res.status(500).send({
        success: false,
        message: "Could not cancel your subscription. Please try again.",
      });
    }
  },
);

export default router;
