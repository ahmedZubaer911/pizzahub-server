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
          },
        },
      );

      console.log("Vendor subscription data:", {
        id: vendor?._id,
        plan: vendor?.subscriptionPlan,
        expiresAt: vendor?.subscriptionExpiresAt,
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

      res.set("Cache-Control", "no-store, no-cache, must-revalidate, private");
      res.set("Pragma", "no-cache");
      res.set("Expires", "0");

      res.send({
        success: true,
        data: {
          plan: isPremium ? "premium" : "free",
          expiresAt: vendor.subscriptionExpiresAt,
          isPremium: Boolean(isPremium),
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
      console.error("Subscription checkout error:", error);

      res.status(500).send({
        success: false,
        message: "Could not create subscription checkout.",
      });
    }
  },
);

export default router;
