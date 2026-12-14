# PizzaHub Server

The REST API for PizzaHub, a multi-role food-ordering platform built with Express.js and MongoDB.

It uses Better Auth for authentication, JWT verification for protected routes, ImgBB for image uploads, and Stripe for vendor Premium subscriptions.

## Features

- REST API using Express 5.
- MongoDB database integration.
- Better Auth authentication.
- JWT verification using Better Auth JWKS.
- Role-based authorization.
- Menu management and approval workflow.
- Menu image uploads through ImgBB.
- Customer cash-on-delivery orders.
- Vendor order management.
- Stripe Premium subscriptions.
- Verified Stripe webhooks.
- Admin management and analytics.

## Tech Stack

- Node.js
- Express.js 5
- MongoDB
- Better Auth
- JWT and jose
- ImgBB
- Stripe
- CORS
- dotenv
- Multer

## Getting Started

### Requirements

- Node.js
- npm
- MongoDB Atlas or local MongoDB
- ImgBB API key
- Stripe account for Premium subscriptions

### 1. Clone the repository

```bash
git clone https://github.com/ahmedZubaer911/pizzahub-server.git
cd pizzahub-server
```

### 2. Install dependencies

```bash
npm install
```

### 3. Environment Variables

Create a `.env` file in the project root:

```env
PORT=8000

CLIENT_URL=http://localhost:3000
BETTER_AUTH_URL=http://localhost:8000
BETTER_AUTH_SECRET=your_better_auth_secret

MONGODB_URI=your_mongodb_connection_string
DB_NAME=pizzahub

IMGBB_API_KEY=your_imgbb_api_key

STRIPE_SECRET_KEY=your_stripe_secret_key
STRIPE_WEBHOOK_SECRET=your_stripe_webhook_secret

GOOGLE_CLIENT_ID=your_google_client_id
GOOGLE_CLIENT_SECRET=your_google_client_secret
```

Use your actual credentials. Never commit the `.env` file.

For production, configure `CLIENT_URL` and `BETTER_AUTH_URL` with your deployed frontend and backend URLs.

The Google OAuth redirect URI, when Google sign-in is enabled, should be:

```text
<BACKEND_URL>/api/auth/callback/google
```

The Stripe webhook endpoint is:

```text
<BACKEND_URL>/api/subscriptions/webhook
```

### 4. Start the development server

```bash
npm run dev
```

The API runs at http://localhost:8000 by default.

### 5. Production

```bash
npm start
```

## Available Scripts

| Command | Description |
|---|---|
| `npm run dev` | Start server using Nodemon |
| `npm start` | Start server using Node.js |

## API Documentation

### Health Check

| Method | Endpoint | Access |
|---|---|---|
| GET | `/` | Public |

### Authentication

Better Auth handles authentication through:

```text
/api/auth/*
```

Protected REST API requests require:

```http
Authorization: Bearer <JWT>
```

The backend verifies JWT signatures using the Better Auth JWKS endpoint and checks the user's role.

### Menu Routes

| Method | Endpoint | Access |
|---|---|---|
| GET | `/api/menu` | Public |
| GET | `/api/menu/:id` | Public |
| GET | `/api/menu/my-menu` | Vendor |
| POST | `/api/menu` | Vendor |
| PUT | `/api/menu/:id` | Vendor |
| DELETE | `/api/menu/:id` | Vendor |

Menu search and filtering parameters:

- `search`
- `category`
- `location`
- `sort`

Sorting options:

- `price_asc`
- `price_desc`

Public menu endpoints return approved items only.

### Image Upload

| Method | Endpoint | Access |
|---|---|---|
| POST | `/api/upload/image` | Vendor |

Send an image using multipart form data with the field name `image`.

Accepted formats: JPG, PNG, WebP.

Maximum size: 5 MB.

### Order Routes

| Method | Endpoint | Access |
|---|---|---|
| POST | `/api/orders` | Customer |
| GET | `/api/orders/my-orders` | Customer |
| GET | `/api/orders/:id` | Customer |
| PATCH | `/api/orders/:id/cancel` | Customer |
| GET | `/api/orders/vendor-orders` | Vendor |
| GET | `/api/orders/vendor-orders/:id` | Vendor |
| PATCH | `/api/orders/vendor-orders/:id/status` | Vendor |

Orders use cash on delivery.

The backend calculates prices using database records and validates item availability, vendor ownership, and order status.

### Subscription Routes

| Method | Endpoint | Access |
|---|---|---|
| GET | `/api/subscriptions/status` | Vendor |
| POST | `/api/subscriptions/checkout` | Vendor |
| POST | `/api/subscriptions/webhook` | Stripe |

Premium subscription price: **USD 25/month**.

Stripe webhooks verify payment events before updating subscription information.

### Admin Routes

All admin routes require administrator authentication.

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/admin/users` | List users |
| PATCH | `/api/admin/users/:id/role` | Update user role |
| GET | `/api/admin/pending-menu` | View pending menu items |
| PATCH | `/api/admin/menu/:id/status` | Approve or reject menu items |
| GET | `/api/admin/transactions` | View transactions |
| GET | `/api/admin/orders` | View and filter platform orders |
| GET | `/api/admin/orders/:id` | View order details |
| GET | `/api/admin/analytics` | Dashboard analytics |

Admin order filters include `page`, `limit`, `search`, `status`, and `vendorId`.

## MongoDB Collections

- `user` — Better Auth users and role/subscription information.
- `menuItems` — Restaurant menu items.
- `orders` — Customer orders.
- `transactions` — Subscription payment records.

## Security

- Environment variables protect private credentials.
- JWT verification protects authenticated routes.
- Role-based authorization protects restricted operations.
- Stripe webhook signatures are verified.
- Menu image uploads have file type and size restrictions.
- Never commit `.env` files.

## Related Repository

- [PizzaHub Client](https://github.com/ahmedZubaer911/pizzahub-client)
- [Live Application](https://pizzahub-client-nu.vercel.app)

## License

Developed as an academic project.
