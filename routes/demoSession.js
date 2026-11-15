import express from 'express';
import { randomUUID } from 'node:crypto';
import { defaultProducts } from '../defaultData/defaultProducts.js';
import { defaultDeliveryOptions } from '../defaultData/defaultDeliveryOptions.js';
import { defaultCart } from '../defaultData/defaultCart.js';
import { defaultOrders } from '../defaultData/defaultOrders.js';

const CART_COOKIE = 'sc_demo_cart_v1';
const ORDERS_COOKIE = 'sc_demo_orders_v1';
const MAX_COOKIE_LENGTH = 3500;
const MAX_CUSTOM_ORDERS = 3;
const DAY_MS = 24 * 60 * 60 * 1000;
const productById = new Map(defaultProducts.map((product) => [product.id, product]));
const deliveryById = new Map(defaultDeliveryOptions.map((option) => [option.id, option]));
const defaultOrderIds = new Set(defaultOrders.map((order) => order.id));
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function encode(value) {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

function readCookie(req, name) {
  const header = req.headers.cookie;
  if (typeof header !== 'string' || header.length > 16384) return null;

  const matches = header.split(';').map((part) => part.trim()).filter((part) => part.startsWith(`${name}=`));
  if (matches.length !== 1) return null;
  const value = matches[0].slice(name.length + 1);
  if (!value || value.length > MAX_COOKIE_LENGTH || !/^[A-Za-z0-9_-]+$/.test(value)) return null;

  try {
    return JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

function writeCookie(res, name, value) {
  const encoded = encode(value);
  if (encoded.length > MAX_COOKIE_LENGTH) throw new Error('Demo cookie exceeded its size limit');
  res.append('Set-Cookie', `${name}=${encoded}; Max-Age=604800; Path=/api; HttpOnly; Secure; SameSite=Lax`);
}

function validCart(lines) {
  if (!Array.isArray(lines) || lines.length > defaultProducts.length) return false;
  const seen = new Set();
  return lines.every((line) => {
    if (!Array.isArray(line) || line.length !== 3) return false;
    const [productId, quantity, deliveryOptionId] = line;
    if (!productById.has(productId) || seen.has(productId) || !deliveryById.has(deliveryOptionId)) return false;
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10) return false;
    seen.add(productId);
    return true;
  });
}

function readCart(req) {
  const lines = readCookie(req, CART_COOKIE);
  return validCart(lines)
    ? lines
    : defaultCart.map(({ productId, quantity, deliveryOptionId }) => [productId, quantity, deliveryOptionId]);
}

function readOrders(req) {
  const orders = readCookie(req, ORDERS_COOKIE);
  if (!Array.isArray(orders) || orders.length > MAX_CUSTOM_ORDERS) return [];
  const seen = new Set();
  const valid = orders.every((order) => {
    if (!Array.isArray(order) || order.length !== 3) return false;
    const [id, orderTimeMs, lines] = order;
    if (typeof id !== 'string' || !uuidPattern.test(id) || defaultOrderIds.has(id) || seen.has(id)) return false;
    if (!Number.isSafeInteger(orderTimeMs) || orderTimeMs < 1577836800000 || orderTimeMs > Date.now() + 60000) return false;
    if (!validCart(lines) || lines.length === 0) return false;
    seen.add(id);
    return true;
  });
  return valid ? orders.sort((a, b) => b[1] - a[1]) : [];
}

function writeOrders(res, orders) {
  const retained = orders.slice(0, MAX_CUSTOM_ORDERS);
  while (retained.length && encode(retained).length > MAX_COOKIE_LENGTH) retained.pop();
  writeCookie(res, ORDERS_COOKIE, retained);
  return retained;
}

function paymentSummary(lines) {
  let totalItems = 0;
  let productCostCents = 0;
  let shippingCostCents = 0;
  for (const [productId, quantity, deliveryOptionId] of lines) {
    totalItems += quantity;
    productCostCents += productById.get(productId).priceCents * quantity;
    shippingCostCents += deliveryById.get(deliveryOptionId).priceCents;
  }
  const totalCostBeforeTaxCents = productCostCents + shippingCostCents;
  const taxCents = Math.round(totalCostBeforeTaxCents * 0.1);
  return { totalItems, productCostCents, shippingCostCents, totalCostBeforeTaxCents, taxCents, totalCostCents: totalCostBeforeTaxCents + taxCents };
}

function cartResponse(lines, expand) {
  return lines.map(([productId, quantity, deliveryOptionId]) => ({
    productId,
    quantity,
    deliveryOptionId,
    ...(expand === 'product' ? { product: productById.get(productId) } : {}),
  }));
}

function orderResponse([id, orderTimeMs, lines]) {
  return {
    id,
    orderTimeMs,
    totalCostCents: paymentSummary(lines).totalCostCents,
    products: lines.map(([productId, quantity, deliveryOptionId]) => ({
      productId,
      quantity,
      estimatedDeliveryTimeMs: orderTimeMs + deliveryById.get(deliveryOptionId).deliveryDays * DAY_MS,
    })),
  };
}

function expandOrder(order, expand) {
  if (expand !== 'products') return order;
  return {
    ...order,
    products: order.products.map((item) => ({ ...item, product: productById.get(item.productId) })),
  };
}

function allOrders(customOrders, expand) {
  return [...customOrders.map(orderResponse), ...defaultOrders]
    .sort((a, b) => b.orderTimeMs - a.orderTimeMs)
    .map((order) => expandOrder(order, expand));
}

// The public sample uses browser cookies rather than a process-local database.
// Any Vercel function instance can reconstruct the same cart/order state. Cookie
// inputs contain only validated product/quantity/delivery tuples; prices and
// totals always come from the server's canonical fictional catalogue.
export function createDemoSessionRouter() {
  const router = express.Router();
  router.use((req, res, next) => {
    res.setHeader('Cache-Control', 'private, no-store');
    res.vary('Cookie');
    next();
  });

  router.get('/cart-items', (req, res) => {
    const cart = readCart(req);
    writeCookie(res, CART_COOKIE, cart);
    res.json(cartResponse(cart, req.query.expand));
  });

  router.post('/cart-items', (req, res) => {
    const { productId, quantity } = req.body ?? {};
    if (!productById.has(productId)) return res.status(400).json({ error: 'Product not found' });
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10) return res.status(400).json({ error: 'Quantity must be an integer between 1 and 10' });
    const cart = readCart(req);
    let item = cart.find((line) => line[0] === productId);
    if (item) {
      if (item[1] + quantity > 10) return res.status(400).json({ error: 'A cart item cannot exceed 10 units' });
      item[1] += quantity;
    } else {
      item = [productId, quantity, '1'];
      cart.push(item);
    }
    writeCookie(res, CART_COOKIE, cart);
    return res.status(201).json(cartResponse([item])[0]);
  });

  router.put('/cart-items/:productId', (req, res) => {
    const cart = readCart(req);
    const item = cart.find((line) => line[0] === req.params.productId);
    if (!item) return res.status(404).json({ error: 'Cart item not found' });
    const { quantity, deliveryOptionId } = req.body ?? {};
    if (quantity !== undefined && (!Number.isInteger(quantity) || quantity < 1 || quantity > 10)) return res.status(400).json({ error: 'Quantity must be an integer between 1 and 10' });
    if (deliveryOptionId !== undefined && !deliveryById.has(deliveryOptionId)) return res.status(400).json({ error: 'Invalid delivery option' });
    if (quantity !== undefined) item[1] = quantity;
    if (deliveryOptionId !== undefined) item[2] = deliveryOptionId;
    writeCookie(res, CART_COOKIE, cart);
    return res.json(cartResponse([item])[0]);
  });

  router.delete('/cart-items/:productId', (req, res) => {
    const cart = readCart(req);
    const index = cart.findIndex((line) => line[0] === req.params.productId);
    if (index === -1) return res.status(404).json({ error: 'Cart item not found' });
    cart.splice(index, 1);
    writeCookie(res, CART_COOKIE, cart);
    return res.status(204).send();
  });

  router.get('/payment-summary', (req, res) => {
    const cart = readCart(req);
    writeCookie(res, CART_COOKIE, cart);
    res.json(paymentSummary(cart));
  });

  router.get('/orders', (req, res) => {
    const orders = readOrders(req);
    writeOrders(res, orders);
    res.json(allOrders(orders, req.query.expand));
  });

  router.post('/orders', (req, res) => {
    const cart = readCart(req);
    if (cart.length === 0) return res.status(400).json({ error: 'Cart is empty' });
    const order = [randomUUID(), Date.now(), cart];
    writeOrders(res, [order, ...readOrders(req)]);
    writeCookie(res, CART_COOKIE, []);
    res.status(201).json(orderResponse(order));
  });

  router.get('/orders/:orderId', (req, res) => {
    const orders = readOrders(req);
    const order = allOrders(orders, req.query.expand).find((item) => item.id === req.params.orderId);
    if (!order) return res.status(404).json({ error: 'Order not found' });
    writeOrders(res, orders);
    return res.json(order);
  });

  return router;
}

export default createDemoSessionRouter();
