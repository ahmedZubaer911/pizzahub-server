import { betterAuth } from "better-auth";
import { mongodbAdapter } from "@better-auth/mongo-adapter";
import { jwt } from "better-auth/plugins";

export const createAuth = (db, client) => {
  return betterAuth({
    baseURL: process.env.BETTER_AUTH_URL,
    secret: process.env.BETTER_AUTH_SECRET,
    database: mongodbAdapter(db, { client }),

    trustedOrigins: [process.env.CLIENT_URL],

    emailAndPassword: {
      enabled: true,
      autoSignIn: false,
    },

    socialProviders: {
      google: {
        clientId: process.env.GOOGLE_CLIENT_ID,
        clientSecret: process.env.GOOGLE_CLIENT_SECRET,
      },
    },

    user: {
      additionalFields: {
        role: {
          type: "string",
          required: false,
          defaultValue: "customer",
          input: false,
        },
        businessName: {
          type: "string",
          required: false,
        },
        subscriptionPlan: {
          type: "string",
          required: false,
          defaultValue: "free",
          input: false,
        },
        subscriptionExpiresAt: {
          type: "date",
          required: false,
          input: false,
        },
      },
    },

    // Assign roles on the server
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            const isVendor = Boolean(user.businessName?.trim());

            return {
              data: {
                ...user,
                role: isVendor ? "vendor" : "customer",
              },
            };
          },
        },
      },
    },

    plugins: [
      jwt({
        jwt: {
          expirationTime: "3d",

          definePayload: ({ user }) => ({
            id: user.id,
            email: user.email,
            role: user.role,
          }),
        },
      }),
    ],
  });
};
