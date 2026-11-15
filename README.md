# E-commerce API Demo

An Express API that powers the sample storefront. It provides a product catalogue, delivery options, cart operations, server-calculated totals, sample orders, and package tracking data.

## Live demos

- API landing page: https://ecommerce-api-demo-selty2.vercel.app/
- Storefront: https://ecommerce-store-demo-selty2.vercel.app/
- Storefront source: https://github.com/Selty-tech/ecommerce-frontend

The API landing page links to the public read endpoints. The demo uses fictional products and simulated orders; it does not accept payments or create customer accounts.

## API endpoints

The hosted API is available under `/api`:

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/products` | List products; add `?search=...` to search names and keywords |
| GET | `/api/delivery-options` | List delivery choices |
| GET / POST | `/api/cart-items` | Read the current cart or add a product |
| PUT / DELETE | `/api/cart-items/:productId` | Change or remove a cart item |
| GET / POST | `/api/orders` | Read recent orders or place a simulated order |
| GET | `/api/orders/:orderId` | Read one order |
| GET | `/api/payment-summary` | Calculate totals for the current cart |

Local Express routes also accept these paths without `/api`, for example `/products`.

## Run locally

Requires Node.js and npm.

```sh
npm install
npm start
```

The API listens on `http://localhost:3000`. Try `http://localhost:3000/products` to see the sample catalogue. Local runs use the SQL.js SQLite-compatible adapter and save the database to `database.sqlite`.

## Demo data and persistence

On the public Vercel demo, each browser keeps a bounded sample cart and its recent orders in secure, HTTP-only cookies. The server calculates product and delivery prices from the sample catalogue. The demo's `/reset` route is available locally only and is disabled on Vercel.

To use persistent PostgreSQL instead, set `DATABASE_URL` to a Supabase Transaction Pooler connection string (port `6543`) in the Vercel project's production environment. The server uses SSL, limits each serverless instance to one database connection, and seeds the sample data on first use. For local Supabase development, copy `.env.example` to `.env` and replace its placeholders. Never commit a real connection string.

## Mobile layout

The API landing page uses fluid page and card spacing, wraps long endpoint text, and gives endpoint links 44-pixel touch targets. The hosted page and all four endpoint links were checked in a browser at 320, 375, 390, 768, and 1440 pixels, plus portrait and landscape viewports.

## Project files

- `server.js` — Express routes and sample database initialization
- `routes/` — product, cart, order, delivery, summary, and demo-session routes
- `models/` — Sequelize models and database adapters
- `api/` — Vercel serverless entry points
- `index.html` — public API demo landing page
- `images/` — product images served to the storefront
