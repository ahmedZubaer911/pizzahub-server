import express from "express";
import { ObjectId } from "mongodb";
import { getDB } from "../config/db.js";
import { verifyToken } from "../middleware/verifyToken.js";
import { authorizeRoles } from "../middleware/authorize.js";

const router = express.Router();

// Create a new customer order
router.post("/", verifyToken, authorizeRoles("customer"), async (req, res) => {
  try {
    const { items, deliveryAddress } = req.body;

    // Validate request
    if (
      !Array.isArray(items) ||
      items.length === 0 ||
      typeof deliveryAddress !== "string" ||
      !deliveryAddress.trim()
    ) {
      return res.status(400).send({
        success: false,
        message: "Please provide order items and a delivery address.",
      });
    }

    // Validate item IDs and quantities
    for (const item of items) {
      if (
        !item ||
        !ObjectId.isValid(item.menuItemId) ||
        !Number.isInteger(item.quantity) ||
        item.quantity < 1
      ) {
        return res.status(400).send({
          success: false,
          message: "Invalid menu item or quantity.",
        });
      }
    }

    const db = getDB();

    // Combine duplicate menu item IDs
    const quantityMap = new Map();

    for (const item of items) {
      const id = item.menuItemId;
      quantityMap.set(id, (quantityMap.get(id) || 0) + item.quantity);
    }

    const menuItemIds = [...quantityMap.keys()].map((id) => new ObjectId(id));

    // Fetch approved menu items from the database
    const menuItems = await db
      .collection("menuItems")
      .find({
        _id: { $in: menuItemIds },
        status: "approved",
      })
      .toArray();

    if (menuItems.length !== menuItemIds.length) {
      return res.status(400).send({
        success: false,
        message: "One or more menu items are unavailable.",
      });
    }

    // All items in one order must belong to the same vendor
    const vendorIds = [...new Set(menuItems.map((item) => item.vendorId))];

    if (vendorIds.length !== 1 || !vendorIds[0]) {
      return res.status(400).send({
        success: false,
        message: "Please order items from one vendor at a time.",
      });
    }

    // Create an order snapshot using trusted database values
    const orderItems = menuItems.map((menuItem) => {
      const quantity = quantityMap.get(menuItem._id.toString());

      return {
        menuItemId: menuItem._id,
        itemName: menuItem.itemName,
        price: Number(menuItem.price),
        quantity,
        subtotal: Number(menuItem.price) * quantity,
      };
    });

    const totalAmount = orderItems.reduce(
      (total, item) => total + item.subtotal,
      0,
    );

    const newOrder = {
      customerId: req.user.id,
      vendorId: vendorIds[0],
      items: orderItems,
      totalAmount,
      deliveryAddress: deliveryAddress.trim(),
      status: "pending",
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const result = await db.collection("orders").insertOne(newOrder);

    res.status(201).send({
      success: true,
      message: "Your order has been placed successfully.",
      data: {
        _id: result.insertedId,
        ...newOrder,
      },
    });
  } catch (error) {
    console.error("Create order error:", error);

    res.status(500).send({
      success: false,
      message: "Failed to place your order.",
    });
  }
});

export default router;
