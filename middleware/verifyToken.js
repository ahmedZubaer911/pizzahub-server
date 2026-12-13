import { createRemoteJWKSet, jwtVerify } from "jose";

let jwks;

const getJWKS = () => {
  if (!jwks) {
    const authURL = process.env.BETTER_AUTH_URL;

    if (!authURL) {
      throw new Error("BETTER_AUTH_URL is not configured");
    }

    jwks = createRemoteJWKSet(new URL("/api/auth/jwks", authURL));
  }

  return jwks;
};

export const verifyToken = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).send({
        success: false,
        message: "Authentication token is required",
      });
    }

    const token = authHeader.split(" ")[1];

    const { payload } = await jwtVerify(token, getJWKS());

    if (!payload.id || !payload.email || !payload.role) {
      return res.status(401).send({
        success: false,
        message: "Invalid authentication token",
      });
    }

    req.user = {
      id: payload.id,
      email: payload.email,
      role: payload.role,
    };

    next();
  } catch (error) {
    return res.status(401).send({
      success: false,
      message: "Invalid or expired authentication token",
    });
  }
};
