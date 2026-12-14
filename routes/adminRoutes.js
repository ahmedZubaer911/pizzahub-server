import express from "express";
import { ObjectId } from "mongodb";
import { getDB } from "../config/db.js";
import { verifyToken } from "../middleware/verifyToken.js";
import { authorizeRoles } from "../middleware/authorize.js";

const router = express.Router();

router.use(verifyToken, authorizeRoles("admin"));

// Get all users
router.get("/users", async (req, res) => {
  try {
    const db = getDB();

    const users = await db
      .collection("user")
      .find(
        {},
        {
          projection: {
            name: 1,
            email: 1,
            role: 1,
            businessName: 1,
            subscriptionPlan: 1,
            createdAt: 1,
          },
        },
      )
      .sort({ createdAt: -1 })
      .toArray();

    res.send({ success: true, data: users });
  } catch (error) {
    console.error("Admin users error:", error);
    res.status(500).send({
      success: false,
      message: "Could not fetch users.",
    });
  }
});

// Update a user's role
router.patch("/users/:id/role", async (req, res) => {
  try {
    const { id } = req.params;
    const { role } = req.body;

    if (!ObjectId.isValid(id)) {
      return res.status(400).send({
        success: false,
        message: "Invalid user ID.",
      });
    }

    if (!["customer", "vendor", "admin"].includes(role)) {
      return res.status(400).send({
        success: false,
        message: "Invalid role.",
      });
    }

    if (id === req.user.id) {
      return res.status(403).send({
        success: false,
        message: "You cannot change your own role.",
      });
    }

    const db = getDB();

    const result = await db
      .collection("user")
      .updateOne({ _id: new ObjectId(id) }, { $set: { role } });

    if (!result.matchedCount) {
      return res.status(404).send({
        success: false,
        message: "User not found.",
      });
    }

    res.send({
      success: true,
      message: "User role updated successfully.",
    });
  } catch (error) {
    console.error("Admin role update error:", error);
    res.status(500).send({
      success: false,
      message: "Could not update user role.",
    });
  }
});

// Get pending menu items
router.get("/pending-menu", async (req, res) => {
  try {
    const db = getDB();

    const items = await db
      .collection("menuItems")
      .find({ status: "pending" })
      .sort({ createdAt: -1 })
      .toArray();

    res.send({ success: true, data: items });
  } catch (error) {
    console.error("Pending menu error:", error);
    res.status(500).send({
      success: false,
      message: "Could not fetch pending menu items.",
    });
  }
});

// Approve or reject a menu item
router.patch("/menu/:id/status", async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    if (!ObjectId.isValid(id)) {
      return res.status(400).send({
        success: false,
        message: "Invalid menu item ID.",
      });
    }

    if (!["approved", "rejected"].includes(status)) {
      return res.status(400).send({
        success: false,
        message: "Status must be approved or rejected.",
      });
    }

    const db = getDB();

    const result = await db.collection("menuItems").updateOne(
      { _id: new ObjectId(id), status: "pending" },
      {
        $set: {
          status,
          reviewedAt: new Date(),
          reviewedBy: req.user.id,
        },
      },
    );

    if (!result.matchedCount) {
      return res.status(404).send({
        success: false,
        message: "Pending menu item not found.",
      });
    }

    res.send({
      success: true,
      message: `Menu item ${status} successfully.`,
    });
  } catch (error) {
    console.error("Menu review error:", error);
    res.status(500).send({
      success: false,
      message: "Could not update menu item status.",
    });
  }
});

// Get all subscription transactions
router.get("/transactions", async (req, res) => {
  try {
    const db = getDB();

    const transactions = await db
      .collection("transactions")
      .find({})
      .sort({ createdAt: -1 })
      .toArray();

    res.send({
      success: true,
      transactions,
    });
  } catch (error) {
    console.error("Fetch transactions error:", error);

    res.status(500).send({
      success: false,
      message: "Failed to fetch transactions.",
    });
  }
});

// Get all platform orders (Admin)
router.get("/orders", async (req, res) => {
  try {
    const db = getDB();
    const ordersCollection = db.collection("orders");
    const usersCollection = db.collection("user");

    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(
      50,
      Math.max(1, parseInt(req.query.limit, 10) || 10),
    );
    const skip = (page - 1) * limit;

    const { search, status, vendorId } = req.query;

    const filter = {};

    // Filter by order status
    const allowedStatuses = [
      "pending",
      "confirmed",
      "preparing",
      "out_for_delivery",
      "delivered",
      "cancelled",
    ];

    if (status) {
      if (!allowedStatuses.includes(status)) {
        return res.status(400).send({
          success: false,
          message: "Invalid order status.",
        });
      }

      filter.status = status;
    }

    // Filter by vendor
    if (vendorId) {
      filter.vendorId = vendorId;
    }

    // Search by order ID, customer, or vendor
    if (search && search.trim()) {
      const term = search.trim();
      const escapedTerm = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const regex = new RegExp(escapedTerm, "i");

      const matchingUsers = await usersCollection
        .find(
          {
            $or: [{ name: regex }, { email: regex }, { businessName: regex }],
          },
          { projection: { _id: 1 } },
        )
        .toArray();

      const matchingUserIds = matchingUsers.map((user) => user._id.toString());

      const searchConditions = [{ customerId: regex }, { vendorId: regex }];

      if (ObjectId.isValid(term)) {
        searchConditions.push({ _id: new ObjectId(term) });
      }

      if (matchingUserIds.length) {
        searchConditions.push(
          { customerId: { $in: matchingUserIds } },
          { vendorId: { $in: matchingUserIds } },
        );
      }

      filter.$or = searchConditions;
    }

    const [orders, totalOrders] = await Promise.all([
      ordersCollection
        .find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .toArray(),

      ordersCollection.countDocuments(filter),
    ]);

    // Attach customer and vendor information
    const userIds = [
      ...new Set(orders.flatMap((order) => [order.customerId, order.vendorId])),
    ];

    const validUserIds = userIds
      .filter((id) => ObjectId.isValid(id))
      .map((id) => new ObjectId(id));

    const users = validUserIds.length
      ? await usersCollection
          .find(
            { _id: { $in: validUserIds } },
            {
              projection: {
                name: 1,
                email: 1,
                businessName: 1,
              },
            },
          )
          .toArray()
      : [];

    const userMap = new Map(users.map((user) => [user._id.toString(), user]));

    const formattedOrders = orders.map((order) => ({
      ...order,
      customer: userMap.get(order.customerId) || null,
      vendor: userMap.get(order.vendorId) || null,
    }));

    res.status(200).send({
      success: true,
      data: formattedOrders,
      pagination: {
        currentPage: page,
        totalPages: Math.ceil(totalOrders / limit),
        totalOrders,
        limit,
      },
    });
  } catch (error) {
    console.error("Admin fetch orders error:", error);

    res.status(500).send({
      success: false,
      message: "Failed to fetch platform orders.",
    });
  }
});

// Get individual order details (Admin)
router.get("/orders/:id", async (req, res) => {
  try {
    const { id } = req.params;

    if (!ObjectId.isValid(id)) {
      return res.status(400).send({
        success: false,
        message: "Invalid order ID.",
      });
    }

    const db = getDB();

    const order = await db.collection("orders").findOne({
      _id: new ObjectId(id),
    });

    if (!order) {
      return res.status(404).send({
        success: false,
        message: "Order not found.",
      });
    }

    const userIds = [order.customerId, order.vendorId]
      .filter((id) => ObjectId.isValid(id))
      .map((id) => new ObjectId(id));

    const users = await db
      .collection("user")
      .find(
        { _id: { $in: userIds } },
        {
          projection: {
            name: 1,
            email: 1,
            businessName: 1,
          },
        },
      )
      .toArray();

    const userMap = new Map(users.map((user) => [user._id.toString(), user]));

    res.status(200).send({
      success: true,
      data: {
        ...order,
        customer: userMap.get(order.customerId) || null,
        vendor: userMap.get(order.vendorId) || null,
      },
    });
  } catch (error) {
    console.error("Admin order details error:", error);

    res.status(500).send({
      success: false,
      message: "Failed to fetch order details.",
    });
  }
});

// Get admin dashboard analytics
router.get("/analytics", async (req, res) => {
  try {
    const db = getDB();

    const users = db.collection("user");
    const menuItems = db.collection("menuItems");
    const orders = db.collection("orders");
    const transactions = db.collection("transactions");

    const [
      totalUsers,
      totalVendors,
      totalCustomers,
      totalAdmins,
      totalMenuItems,
      approvedMenuItems,
      pendingMenuItems,
      totalOrders,
      orderStatuses,
      revenueResult,
      recentTransactions,
    ] = await Promise.all([
      users.countDocuments(),
      users.countDocuments({ role: "vendor" }),
      users.countDocuments({ role: "customer" }),
      users.countDocuments({ role: "admin" }),

      menuItems.countDocuments(),
      menuItems.countDocuments({ status: "approved" }),
      menuItems.countDocuments({ status: "pending" }),

      orders.countDocuments(),
      orders
        .aggregate([
          {
            $group: {
              _id: "$status",
              count: { $sum: 1 },
            },
          },
        ])
        .toArray(),

      transactions
        .aggregate([
          { $match: { status: "paid" } },
          {
            $group: {
              _id: null,
              totalRevenue: { $sum: "$amountCents" },
            },
          },
        ])
        .toArray(),

      transactions
        .find(
          {},
          {
            projection: {
              vendorName: 1,
              vendorEmail: 1,
              amountCents: 1,
              currency: 1,
              status: 1,
              createdAt: 1,
              paymentType: 1,
            },
          },
        )
        .sort({ createdAt: -1 })
        .limit(5)
        .toArray(),
    ]);

    const ordersByStatus = {};

    orderStatuses.forEach((item) => {
      ordersByStatus[item._id] = item.count;
    });

    res.send({
      success: true,
      data: {
        users: {
          total: totalUsers,
          vendors: totalVendors,
          customers: totalCustomers,
          admins: totalAdmins,
        },
        menu: {
          total: totalMenuItems,
          approved: approvedMenuItems,
          pending: pendingMenuItems,
        },
        orders: {
          total: totalOrders,
          byStatus: ordersByStatus,
        },
        revenue: {
          totalCents: revenueResult[0]?.totalRevenue || 0,
          currency: "USD",
        },
        recentTransactions,
      },
    });
  } catch (error) {
    console.error("Admin analytics error:", error);

    res.status(500).send({
      success: false,
      message: "Could not fetch dashboard analytics.",
    });
  }
});

export default router;
