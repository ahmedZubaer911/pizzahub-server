
import express from "express";
import multer from "multer";
import { verifyToken } from "../middleware/verifyToken.js";
import { authorizeRoles } from "../middleware/authorize.js";

const router = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 5 * 1024 * 1024, // 5 MB
  },
  fileFilter: (req, file, cb) => {
    const allowedTypes = [
      "image/jpeg",
      "image/png",
      "image/webp",
    ];

    if (!allowedTypes.includes(file.mimetype)) {
      return cb(new Error("Only JPG, PNG, and WebP images are allowed."));
    }

    cb(null, true);
  },
});

// Upload an image to ImgBB (Vendor only)
router.post(
  "/image",
  verifyToken,
  authorizeRoles("vendor"),
  upload.single("image"),
  async (req, res) => {
    try {
      if (!req.file) {
        return res.status(400).send({
          success: false,
          message: "Please select an image.",
        });
      }

      const apiKey = process.env.IMGBB_API_KEY;

      if (!apiKey) {
        throw new Error("ImgBB API key is not configured.");
      }

      const formData = new FormData();

      formData.append(
        "image",
        req.file.buffer.toString("base64"),
      );

      const response = await fetch(
        `https://api.imgbb.com/1/upload?key=${apiKey}`,
        {
          method: "POST",
          body: formData,
        },
      );

      const result = await response.json();

      if (!response.ok || !result.success) {
        console.error("ImgBB upload failed:", result);

        return res.status(502).send({
          success: false,
          message: "Image upload failed. Please try again.",
        });
      }

      res.status(200).send({
        success: true,
        message: "Image uploaded successfully.",
        data: {
          url: result.data.url,
          displayUrl: result.data.display_url,
        },
      });
    } catch (error) {
      console.error("Image upload error:", error);

      res.status(500).send({
        success: false,
        message: "Failed to upload image.",
      });
    }
  },
);

export default router;
