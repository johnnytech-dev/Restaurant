/** HTTP layer for the public menu. */
import type { RequestHandler } from 'express';
import { z } from 'zod';
import * as menuService from './menu.service.js';

const itemsQuery = z.object({ category: z.string().trim().min(1).optional() });
const itemParams = z.object({ id: z.string().trim().min(1).max(100) });

export const getCategories: RequestHandler = async (_req, res) => {
  res.json(await menuService.listCategories());
};

export const getItems: RequestHandler = async (req, res) => {
  const { category } = itemsQuery.parse(req.query);
  res.json(await menuService.listItems(category));
};

export const getItem: RequestHandler = async (req, res) => {
  const { id } = itemParams.parse(req.params);
  res.json(await menuService.getItem(id));
};

export const getStatus: RequestHandler = async (_req, res) => {
  res.json(await menuService.getStatus());
};
