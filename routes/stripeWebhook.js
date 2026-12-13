import { ObjectId } from "mongodb";
import { getDB } from "../config/db.js";
import stripe from "../config/stripe.js";

const updatePremium = async (subscription, userId) => {
  if (!userId || !ObjectId.isValid(userId)) {
    throw new Error("Invalid vendor ID in Stripe subscription metadata.");
  }

  if (!["active", "trialing"].includes(subscription.status)) {
    return;
  }

  const db = getDB();

  await db.collection("user").updateOne(
    { _id: new ObjectId(userId) },
    {
      $set: {
        subscriptionPlan: "premium",
        subscriptionExpiresAt: new Date(
          (subscription.current_period_end ||
            subscription.items?.data?.[0]?.current_period_end) * 1000,
        ),
        stripeCustomerId:
          typeof subscription.customer === "string"
            ? subscription.customer
            : subscription.customer.id,
        stripeSubscriptionId: subscription.id,
      },
    },
  );
};

export const stripeWebhook = async (req, res) => {
  let event;

  try {
    event = stripe.webhooks.constructEvent(
      req.body,
      req.headers["stripe-signature"],
      process.env.STRIPE_WEBHOOK_SECRET,
    );
  } catch (error) {
    console.error("Stripe signature verification failed:", error.message);
    return res.status(400).send(`Webhook Error: ${error.message}`);
  }

  try {
    switch (event.type) {
      case "checkout.session.completed": {
        const session = event.data.object;

        if (session.mode === "subscription" && session.subscription) {
          const subscription = await stripe.subscriptions.retrieve(
            typeof session.subscription === "string"
              ? session.subscription
              : session.subscription.id,
          );

          await updatePremium(
            subscription,
            session.metadata?.userId || subscription.metadata?.userId,
          );
        }

        break;
      }

      case "invoice.paid": {
        const invoice = event.data.object;

        const subscriptionId =
          invoice.subscription ||
          invoice.parent?.subscription_details?.subscription;

        if (subscriptionId) {
          const subscription = await stripe.subscriptions.retrieve(
            typeof subscriptionId === "string"
              ? subscriptionId
              : subscriptionId.id,
          );

          await updatePremium(subscription, subscription.metadata?.userId);
        }

        break;
      }

      case "customer.subscription.deleted": {
        const subscription = event.data.object;
        const userId = subscription.metadata?.userId;

        if (userId && ObjectId.isValid(userId)) {
          const db = getDB();

          await db.collection("user").updateOne(
            { _id: new ObjectId(userId) },
            {
              $set: {
                subscriptionPlan: "free",
                subscriptionExpiresAt: null,
                stripeSubscriptionId: null,
              },
            },
          );
        }

        break;
      }

      default:
        console.log(`Unhandled Stripe event: ${event.type}`);
    }

    return res.send({ received: true });
  } catch (error) {
    console.error("Stripe webhook processing error:", error);

    // Stripe can retry when processing fails.
    return res.status(500).send({
      success: false,
      message: "Webhook processing failed.",
    });
  }
};
