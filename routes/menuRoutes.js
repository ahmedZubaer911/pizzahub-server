import express from "express";
import { getDB } from "../config/db.js";
import { ObjectId } from "mongodb";

const router = express.Router();

// Escape special regex characters in search input
const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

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

export default router;
