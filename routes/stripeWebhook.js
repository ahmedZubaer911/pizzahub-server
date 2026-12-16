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
        cancelAtPeriodEnd: Boolean(subscription.cancel_at_period_end),
      },
    },
  );
};

// Save successful subscription payment
const saveTransaction = async (invoice, subscription, userId) => {
  if (!userId || !ObjectId.isValid(userId)) {
    throw new Error("Invalid vendor ID for transaction.");
  }

  const db = getDB();

  const vendor = await db
    .collection("user")
    .findOne(
      { _id: new ObjectId(userId) },
      { projection: { name: 1, email: 1 } },
    );

  if (!vendor) {
    throw new Error("Vendor not found for transaction.");
  }

  const paymentIntent =
    invoice.payment_intent ||
    invoice.payments?.data?.[0]?.payment?.payment_intent;

  await db.collection("transactions").updateOne(
    { stripeInvoiceId: invoice.id },
    {
      $setOnInsert: {
        vendorId: userId,
        vendorName: vendor.name,
        vendorEmail: vendor.email,
        amountCents: invoice.amount_paid,
        currency: invoice.currency,
        status: "paid",
        paymentType: "subscription",
        description: "PizzaHub Premium subscription",
        stripeInvoiceId: invoice.id,
        stripePaymentIntentId:
          typeof paymentIntent === "string"
            ? paymentIntent
            : paymentIntent?.id || null,
        stripeSubscriptionId: subscription.id,
        createdAt: new Date(invoice.created * 1000),
      },
    },
    { upsert: true },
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

          const userId = subscription.metadata?.userId;

          await updatePremium(subscription, userId);
          await saveTransaction(invoice, subscription, userId);
        }

        break;
      }

      case "customer.subscription.updated": {
        const subscription = event.data.object;
        const userId = subscription.metadata?.userId;

        if (userId && ObjectId.isValid(userId)) {
          const db = getDB();

          const expiresAt =
            subscription.current_period_end ||
            subscription.items?.data?.[0]?.current_period_end;

          await db.collection("user").updateOne(
            { _id: new ObjectId(userId) },
            {
              $set: {
                cancelAtPeriodEnd: Boolean(subscription.cancel_at_period_end),
                ...(expiresAt
                  ? { subscriptionExpiresAt: new Date(expiresAt * 1000) }
                  : {}),
              },
            },
          );

          if (["active", "trialing"].includes(subscription.status)) {
            await updatePremium(subscription, userId);
          }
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
                cancelAtPeriodEnd: false,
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

    return res.status(500).send({
      success: false,
      message: "Webhook processing failed.",
    });
  }
};
