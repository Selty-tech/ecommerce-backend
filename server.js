import express from 'express';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
import { sequelize } from './models/index.js';
import productRoutes from './routes/products.js';
import deliveryOptionRoutes from './routes/deliveryOptions.js';
import cartItemRoutes from './routes/cartItems.js';
import orderRoutes from './routes/orders.js';
import resetRoutes from './routes/reset.js';
import paymentSummaryRoutes from './routes/paymentSummary.js';
import { createDemoSessionRouter } from './routes/demoSession.js';
import { Product } from './models/Product.js';
import { DeliveryOption } from './models/DeliveryOption.js';
import { CartItem } from './models/CartItem.js';
import { Order } from './models/Order.js';
import { defaultProducts } from './defaultData/defaultProducts.js';
import { defaultDeliveryOptions } from './defaultData/defaultDeliveryOptions.js';
import { defaultCart } from './defaultData/defaultCart.js';
import { defaultOrders } from './defaultData/defaultOrders.js';

const app = express();
const PORT = process.env.PORT || 3000;
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const isCookieDemo = Boolean(process.env.VERCEL && !process.env.DATABASE_URL);

// Middleware
app.use(cors());
app.use(express.json());

// Serve images from the images folder
app.use('/images', express.static(path.join(__dirname, 'images')));
app.use('/api/images', express.static(path.join(__dirname, 'images')));

// Mount both forms because serverless adapters may strip the /api prefix.
for (const prefix of ['', '/api']) {
  app.use(`${prefix}/products`, productRoutes);
  app.use(`${prefix}/delivery-options`, deliveryOptionRoutes);
  if (isCookieDemo) {
    app.use(prefix || '/', createDemoSessionRouter());
  } else {
    app.use(`${prefix}/cart-items`, cartItemRoutes);
    app.use(`${prefix}/orders`, orderRoutes);
    app.use(`${prefix}/payment-summary`, paymentSummaryRoutes);
  }
  // The reset endpoint is useful in local development, but must not be public:
  // it would let any visitor erase the shared Supabase demo data.
  if (!process.env.VERCEL) app.use(`${prefix}/reset`, resetRoutes);
  app.use(`${prefix}/images`, express.static(path.join(__dirname, 'images')));
}

// Keep the API useful when opened directly during a portfolio review.
app.get(['/', '/api', '/api/'], (req, res) => {
  res.json({
    name: 'E-commerce demo API',
    demo: true,
    persistence: isCookieDemo ? 'per-browser sample cart and orders stored in secure cookies' : process.env.DATABASE_URL ? 'Supabase Postgres' : 'local sample database',
    endpoints: ['/api/products', '/api/delivery-options', '/api/cart-items', '/api/orders', '/api/payment-summary']
  });
});

// Error handling middleware
/* eslint-disable no-unused-vars */
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).json({ error: 'Something went wrong!' });
});
/* eslint-enable no-unused-vars */

// Create tables and seed the sample catalogue once. The PostgreSQL advisory
// lock prevents concurrent Vercel cold starts from seeding duplicate rows.
async function initializeDatabase(transaction) {
  await sequelize.sync({ transaction });

  const productCount = await Product.count({ transaction });
  if (productCount > 0) return;

  const timestamp = Date.now();
  const withTimestamps = (items) => items.map((item, index) => ({
    ...item,
    createdAt: new Date(timestamp + index),
    updatedAt: new Date(timestamp + index)
  }));

  await Product.bulkCreate(withTimestamps(defaultProducts), { transaction });
  await DeliveryOption.bulkCreate(withTimestamps(defaultDeliveryOptions), { transaction });
  await CartItem.bulkCreate(withTimestamps(defaultCart), { transaction });
  await Order.bulkCreate(withTimestamps(defaultOrders), { transaction });

  console.log('Default data added to the database.');
}

if (sequelize.getDialect() === 'postgres') {
  await sequelize.transaction(async (transaction) => {
    await sequelize.query('SELECT pg_advisory_xact_lock(7902395281142)', { transaction });
    await initializeDatabase(transaction);
  });
} else {
  // The sql.js adapter keeps a single in-memory connection. A Sequelize
  // transaction closes its connection after commit, so initialize it directly.
  await initializeDatabase();
}

// Vercel imports this Express app as a serverless function. Keep local use intact.
if (!process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(`Server is running on port ${PORT}`);
  });
}

export default app;
