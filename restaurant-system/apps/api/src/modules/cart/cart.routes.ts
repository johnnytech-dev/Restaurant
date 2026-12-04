/** Cart endpoints. Signed-in users use their token; guests get a signed cart cookie. */
import { Router } from 'express';
import { authenticate, optionalAuthenticate } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { addItem, addItemBody, getCart, mergeCart, removeItem, setTable, tableBody, updateItem, updateItemBody } from './cart.controller.js';

export const cartRoutes = Router();

// All routes accept ?fulfillment=DINE_IN|PICKUP|DELIVERY (default DINE_IN) for the totals.
cartRoutes.get('/', optionalAuthenticate, getCart);
cartRoutes.post('/items', optionalAuthenticate, validate(addItemBody), addItem);
cartRoutes.patch('/items/:id', optionalAuthenticate, validate(updateItemBody), updateItem);
cartRoutes.delete('/items/:id', optionalAuthenticate, removeItem);
cartRoutes.post('/merge', authenticate, mergeCart);
cartRoutes.put('/table', optionalAuthenticate, validate(tableBody), setTable); // { table: 4 | null }
