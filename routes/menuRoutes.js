import express from "express";
import { getDB } from "../config/db.js";
import { ObjectId } from "mongodb";
import { verifyToken } from "../middleware/verifyToken.js";
import { authorizeRoles } from "../middleware/authorize.js";

const router = express.Router();

// Escape special regex characters in search input
const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Add a new menu item (Vendor only)
router.post("/", verifyToken, authorizeRoles("vendor"), async (req, res) => {
  try {
    const { itemName, category, description, price, location, images } =
      req.body;

    // Validate required fields
    if (
      !itemName?.trim() ||
      !category?.trim() ||
      !description?.trim() ||
      !location?.trim() ||
      !Array.isArray(images) ||
      images.length === 0 ||
      !images.every((image) => typeof image === "string" && image.trim()) ||
      !Number.isFinite(Number(price)) ||
      Number(price) <= 0
    ) {
      return res.status(400).send({
        success: false,
        message: "Please provide all required menu item details.",
      });
    }

    const db = getDB();

    // Get the authenticated vendor's account
    if (!ObjectId.isValid(req.user.id)) {
      return res.status(401).send({
        success: false,
        message: "Invalid vendor account.",
      });
    }

    const vendor = await db.collection("user").findOne({
      _id: new ObjectId(req.user.id),
    });

    if (!vendor) {
      return res.status(404).send({
        success: false,
        message: "Vendor account not found.",
      });
    }

    // Check whether the vendor has an active Premium subscription
    const isPremium =
      vendor.subscriptionPlan === "premium" &&
      vendor.subscriptionExpiresAt &&
      new Date(vendor.subscriptionExpiresAt) > new Date();

    // Free vendors can have up to 3 approved or pending items
    if (!isPremium) {
      const activeItemCount = await db.collection("menuItems").countDocuments({
        vendorId: req.user.id,
        status: { $in: ["approved", "pending"] },
      });

      if (activeItemCount >= 3) {
        return res.status(403).send({
          success: false,
          message:
            "Free vendors can have a maximum of 3 menu items. Upgrade to Premium to add more.",
        });
      }
    }

    const newMenuItem = {
      vendorId: req.user.id,
      itemName: itemName.trim(),
      category: category.trim(),
      description: description.trim(),
      price: Number(price),
      location: location.trim(),
      images: images.map((image) => image.trim()),
      status: "pending",
      createdAt: new Date(),
    };

    const result = await db.collection("menuItems").insertOne(newMenuItem);

    res.status(201).send({
      success: true,
      message: "Menu item submitted for admin approval.",
      data: {
        _id: result.insertedId,
        ...newMenuItem,
      },
    });
  } catch (error) {
    console.error("Add menu item error:", error);

    res.status(500).send({
      success: false,
      message: "Failed to add menu item.",
    });
  }
});

// Get approved menu items with search, filters, and sorting
router.get("/", async (req, res) => {
  try {
    const db = getDB();

    const { search, category, location, sort } = req.query;

    // Base query: only approved menu items
    const query = {
      status: "approved",
    };

    // Search by item name
    if (search?.trim()) {
      query.itemName = {
        $regex: escapeRegex(search.trim()),
        $options: "i",
      };
    }

    // Filter by category
    if (category?.trim()) {
      query.category = {
        $regex: `^${escapeRegex(category.trim())}$`,
        $options: "i",
      };
    }

    // Filter by location
    if (location?.trim()) {
      query.location = {
        $regex: escapeRegex(location.trim()),
        $options: "i",
      };
    }

    // Sorting options
    const sortOptions = {
      price_asc: { price: 1 },
      price_desc: { price: -1 },
    };

    const sortBy = sortOptions[sort] || { createdAt: -1 };

    const menuItems = await db
      .collection("menuItems")
      .find(query)
      .sort(sortBy)
      .toArray();

    res.status(200).send({
      success: true,
      count: menuItems.length,
      data: menuItems,
    });
  } catch (error) {
    console.error("Get menu items error:", error);

    res.status(500).send({
      success: false,
      message: "Failed to fetch menu items.",
    });
  }
});

// Get the authenticated vendor's own menu items
router.get(
  "/my-menu",
  verifyToken,
  authorizeRoles("vendor"),
  async (req, res) => {
    try {
      const db = getDB();

      const menuItems = await db
        .collection("menuItems")
        .find({ vendorId: req.user.id })
        .sort({ createdAt: -1 })
        .toArray();

      res.status(200).send({
        success: true,
        count: menuItems.length,
        data: menuItems,
      });
    } catch (error) {
      console.error("Get vendor menu error:", error);

      res.status(500).send({
        success: false,
        message: "Failed to fetch your menu items.",
      });
    }
  },
);

// Get a single approved menu item by ID
router.get("/:id", async (req, res) => {
  try {
    const { id } = req.params;

    if (!ObjectId.isValid(id)) {
      return res.status(400).send({
        success: false,
        message: "Invalid menu item ID.",
      });
    }

    const db = getDB();

    const menuItem = await db.collection("menuItems").findOne({
      _id: new ObjectId(id),
      status: "approved",
    });

    if (!menuItem) {
      return res.status(404).send({
        success: false,
        message: "Menu item not found.",
      });
    }

    res.status(200).send({
      success: true,
      data: menuItem,
    });
  } catch (error) {
    console.error("Get menu item error:", error);

    res.status(500).send({
      success: false,
      message: "Failed to fetch menu item.",
    });
  }
});

// Update a vendor's own menu item
router.put("/:id", verifyToken, authorizeRoles("vendor"), async (req, res) => {
  try {
    const { id } = req.params;
    const { itemName, category, description, price, location, images } =
      req.body;

    if (!ObjectId.isValid(id)) {
      return res.status(400).send({
        success: false,
        message: "Invalid menu item ID.",
      });
    }

    // Validate updated details
    if (
      !itemName?.trim() ||
      !category?.trim() ||
      !description?.trim() ||
      !location?.trim() ||
      !Array.isArray(images) ||
      images.length === 0 ||
      !images.every((image) => typeof image === "string" && image.trim()) ||
      !Number.isFinite(Number(price)) ||
      Number(price) <= 0
    ) {
      return res.status(400).send({
        success: false,
        message: "Please provide all required menu item details.",
      });
    }

    const db = getDB();

    // Only update an item owned by the logged-in vendor
    const result = await db.collection("menuItems").updateOne(
      {
        _id: new ObjectId(id),
        vendorId: req.user.id,
      },
      {
        $set: {
          itemName: itemName.trim(),
          category: category.trim(),
          description: description.trim(),
          price: Number(price),
          location: location.trim(),
          images: images.map((image) => image.trim()),
          status: "pending",
          updatedAt: new Date(),
        },
      },
    );

    if (result.matchedCount === 0) {
      return res.status(404).send({
        success: false,
        message: "Menu item not found or you don't own this item.",
      });
    }

    const updatedItem = await db.collection("menuItems").findOne({
      _id: new ObjectId(id),
      vendorId: req.user.id,
    });

    res.status(200).send({
      success: true,
      message: "Menu item updated and submitted for admin approval.",
      data: updatedItem,
    });
  } catch (error) {
    console.error("Update menu item error:", error);

    res.status(500).send({
      success: false,
      message: "Failed to update menu item.",
    });
  }
});

// Delete a vendor's own menu item
router.delete(
  "/:id",
  verifyToken,
  authorizeRoles("vendor"),
  async (req, res) => {
    try {
      const { id } = req.params;

      if (!ObjectId.isValid(id)) {
        return res.status(400).send({
          success: false,
          message: "Invalid menu item ID.",
        });
      }

      const db = getDB();

      const result = await db.collection("menuItems").deleteOne({
        _id: new ObjectId(id),
        vendorId: req.user.id,
      });

      if (result.deletedCount === 0) {
        return res.status(404).send({
          success: false,
          message: "Menu item not found or you don't own this item.",
        });
      }

      res.status(200).send({
        success: true,
        message: "Menu item deleted successfully.",
      });
    } catch (error) {
      console.error("Delete menu item error:", error);

      res.status(500).send({
        success: false,
        message: "Failed to delete menu item.",
      });
    }
  },
);

export default router;
