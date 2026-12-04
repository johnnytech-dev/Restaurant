/**
 * The menu used by the web app's mock mode (VITE_USE_MOCK_API). It mirrors the seed data in
 * apps/api/prisma/migrations/0_init/migration.sql (the database source of truth): same names,
 * descriptions, prices, prep times, flags, station labels and options. Ids here are readable slugs;
 * the real database uses UUIDs. Prices are in minor units (for UGX, 1 = UGX 1); go-live placeholders set by migration 7_uganda_currency.
 */
import type { MenuCategoryId } from './menu.js';

export interface CatalogOption {
  id: string;
  group: string;
  name: string;
  priceDeltaCents: number;
  isDefault: boolean;
  sortOrder: number;
}

export interface CatalogItem {
  id: string;
  category: MenuCategoryId;
  name: string;
  description: string;
  priceCents: number;
  prepTimeMin: number;
  imageUrl: string | null;
  isAvailable: boolean;
  isVegan: boolean;
  isGlutenFree: boolean;
  sortOrder: number;
  /** Kitchen-only routing label. Never sent to customer endpoints. */
  stationLabel: string;
  options: CatalogOption[];
  /** Allergen codes (mock mode; mirrors migration 4_allergens, to be confirmed by the kitchen). */
  allergens?: string[];
}

type ItemInput = Omit<CatalogItem, 'imageUrl' | 'isAvailable' | 'isVegan' | 'isGlutenFree' | 'options' | 'sortOrder'> &
  Partial<Pick<CatalogItem, 'isAvailable' | 'isVegan' | 'isGlutenFree' | 'options'>>;

/**
 * Allergens per dish, seeded by migration 4_allergens. TO BE CONFIRMED BY THE KITCHEN: these are sensible
 * starting values from the dish descriptions, not a verified allergen declaration.
 */
export const DISH_ALLERGENS: Record<string, string[]> = {
  'truffle-ricotta-bruschetta': ['gluten', 'dairy'],
  'heirloom-tomato-carpaccio': ['sulphites'],
  'charred-broccolini-bites': ['sesame'],
  'heirloom-burrata': ['dairy'],
  'smoked-wagyu-burger': ['gluten', 'dairy', 'eggs', 'sesame', 'mustard'],
  'charred-wagyu-sando': ['gluten', 'dairy', 'eggs', 'soy'],
  'dry-aged-ribeye': ['celery', 'sulphites'],
  'smoked-sea-salt-fries': [],
  'cold-brew-tonic': [],
  'sparkling-mineral': [],
  'nitro-cold-brew-reserve': [],
  'olive-oil-cake': ['gluten', 'eggs', 'dairy'],
  'dark-chocolate-pot-de-creme': ['dairy', 'eggs', 'soy'],
};

function items(list: ItemInput[]): CatalogItem[] {
  return list.map((item, index) => ({
    // Bundled photo (apps/web/public/images/menu, credited in CREDITS.md); migration 2_menu_images sets the same path.
    imageUrl: `/images/menu/${item.id}-960.webp`,
    isAvailable: true,
    isVegan: false,
    isGlutenFree: false,
    options: [],
    sortOrder: index,
    allergens: DISH_ALLERGENS[item.id] ?? [],
    ...item,
  }));
}

export const CATALOG: readonly CatalogItem[] = [
  ...items([
    {
      id: 'truffle-ricotta-bruschetta',
      category: 'starters',
      name: 'Truffle Ricotta Bruschetta',
      description: 'Charred sourdough, house ricotta, black summer truffle',
      priceCents: 18_000,
      prepTimeMin: 12,
      isVegan: false,
      isGlutenFree: false,
      isAvailable: true,
      stationLabel: 'Kitchen'
    },
    {
      id: 'heirloom-tomato-carpaccio',
      category: 'starters',
      name: 'Heirloom Tomato Carpaccio',
      description: 'Aged balsamic reduction, crisp capers, Maldon sea salt',
      priceCents: 16_000,
      prepTimeMin: 8,
      isVegan: true,
      isGlutenFree: true,
      isAvailable: true,
      stationLabel: 'Kitchen'
    },
    {
      id: 'charred-broccolini-bites',
      category: 'starters',
      name: 'Charred Broccolini Bites',
      description: 'Toasted sesame crunch, spicy preserved lemon',
      priceCents: 14_000,
      prepTimeMin: 10,
      isVegan: false,
      isGlutenFree: true,
      isAvailable: true,
      stationLabel: 'Kitchen'
    },
    {
      id: 'heirloom-burrata',
      category: 'starters',
      name: 'Heirloom Burrata',
      description: 'Fresh burrata, heirloom tomato, basil oil',
      priceCents: 19_000,
      prepTimeMin: 8,
      isVegan: false,
      isGlutenFree: true,
      isAvailable: true,
      stationLabel: 'Kitchen'
    },
  ]),
  ...items([
    {
      id: 'smoked-wagyu-burger',
      category: 'mains',
      name: 'Smoked Wagyu Burger',
      description: 'Prime ground wagyu chuck, 24-month aged cheddar, caramelized shallots, house-made dill pickles, toasted artisanal brioche',
      priceCents: 28_000,
      prepTimeMin: 18,
      isVegan: false,
      isGlutenFree: false,
      isAvailable: true,
      stationLabel: 'Grill',
      options: [
        {
          id: 'smoked-wagyu-burger--regular',
          group: 'Portion size',
          name: 'Regular (200g)',
          priceDeltaCents: 0,
          isDefault: true,
          sortOrder: 1
        },
        {
          id: 'smoked-wagyu-burger--double',
          group: 'Portion size',
          name: 'Double Patty (350g)',
          priceDeltaCents: 8_000,
          isDefault: false,
          sortOrder: 2
        },
        {
          id: 'smoked-wagyu-burger--truffle',
          group: 'Portion size',
          name: 'Wagyu Truffle Edition',
          priceDeltaCents: 12_000,
          isDefault: false,
          sortOrder: 3
        }
      ]
    },
    {
      id: 'charred-wagyu-sando',
      category: 'mains',
      name: 'Charred Wagyu Sando',
      description: 'Charred wagyu, artisanal milk bread',
      priceCents: 32_000,
      prepTimeMin: 15,
      isVegan: false,
      isGlutenFree: false,
      isAvailable: true,
      stationLabel: 'Grill'
    },
    {
      id: 'dry-aged-ribeye',
      category: 'mains',
      name: 'Dry-Aged Ribeye 300g',
      description: 'Charred broccolini, bone marrow jus, smoked salt',
      priceCents: 48_000,
      prepTimeMin: 25,
      isVegan: false,
      isGlutenFree: true,
      isAvailable: false,
      stationLabel: 'Grill'
    },
    {
      id: 'smoked-sea-salt-fries',
      category: 'mains',
      name: 'Smoked Sea Salt Fries',
      description: 'Hand-cut fries, smoked sea salt',
      priceCents: 12_000,
      prepTimeMin: 10,
      isVegan: true,
      isGlutenFree: true,
      isAvailable: true,
      stationLabel: 'Kitchen'
    },
  ]),
  ...items([
    {
      id: 'cold-brew-tonic',
      category: 'drinks',
      name: 'Cold Brew Tonic',
      description: 'Cold brew over tonic with citrus',
      priceCents: 8_000,
      prepTimeMin: 3,
      isVegan: true,
      isGlutenFree: true,
      isAvailable: true,
      stationLabel: 'Bar',
      options: [
        {
          id: 'cold-brew-tonic--house',
          group: 'Coffee beans',
          name: 'House blend',
          priceDeltaCents: 0,
          isDefault: true,
          sortOrder: 1
        },
        {
          id: 'cold-brew-tonic--ethiopian',
          group: 'Coffee beans',
          name: 'Single Origin Ethiopian',
          priceDeltaCents: 0,
          isDefault: false,
          sortOrder: 2
        }
      ]
    },
    {
      id: 'sparkling-mineral',
      category: 'drinks',
      name: 'Sparkling Mineral',
      description: 'Chilled sparkling mineral water',
      priceCents: 5_000,
      prepTimeMin: 1,
      isVegan: true,
      isGlutenFree: true,
      isAvailable: true,
      stationLabel: 'Bar'
    },
    {
      id: 'nitro-cold-brew-reserve',
      category: 'drinks',
      name: 'Nitro Cold Brew Reserve',
      description: 'Nitrogen-infused cold brew',
      priceCents: 15_000,
      prepTimeMin: 3,
      isVegan: true,
      isGlutenFree: true,
      isAvailable: true,
      stationLabel: 'Bar'
    },
  ]),
  ...items([
    {
      id: 'olive-oil-cake',
      category: 'dessert',
      name: 'Olive Oil Cake',
      description: 'Citrus glaze, whipped mascarpone',
      priceCents: 11_000,
      prepTimeMin: 6,
      isVegan: false,
      isGlutenFree: false,
      isAvailable: true,
      stationLabel: 'Kitchen'
    },
    {
      id: 'dark-chocolate-pot-de-creme',
      category: 'dessert',
      name: 'Dark Chocolate Pot de Creme',
      description: '70% dark chocolate, sea salt',
      priceCents: 12_000,
      prepTimeMin: 5,
      isVegan: false,
      isGlutenFree: true,
      isAvailable: true,
      stationLabel: 'Kitchen'
    },
  ]),
];
