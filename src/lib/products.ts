import "server-only";
import catalog from "@/data/catalog.json";
import collectionData from "@/data/collections.json";

export type ProductImage = { src: string; width: number; height: number; alt: string };

export type Variant = {
  id: number;
  title: string;
  options: string[];
  price: number;
  compareAtPrice: number | null;
  available: boolean;
  sku: string | null;
  requiresShipping: boolean;
  image: string | null;
};

/** Shopify `/products/<handle>.js` payload (captured from the live store, asset URLs localised by prepare.py). */
export type ProductJs = {
  id: number;
  handle: string;
  title: string;
  type?: string;
  vendor?: string;
  featured_image?: string | null;
  variants: {
    id: number;
    title: string;
    price: number;
    compare_at_price: number | null;
    available: boolean;
    featured_image?: { src: string; width: number; height: number } | null;
    selling_plan_allocations?: { selling_plan_id: number; price: number; compare_at_price: number; per_delivery_price: number }[];
  }[];
  selling_plan_groups?: { id: string; name: string; options: unknown[]; selling_plans: { id: number; name: string; description: string | null; options: { name: string; value: string }[]; recurring_deliveries: boolean; price_adjustments: unknown[] }[] }[];
  [k: string]: unknown;
};

export type Product = {
  id: number;
  handle: string;
  title: string;
  vendor: string;
  type: string;
  tags: string[];
  bodyHtml: string;
  options: { name: string; values: string[] }[];
  variants: Variant[];
  images: ProductImage[];
  js: ProductJs | Record<string, never>;
  /** Hidden product (not in /products.json): only known from a captured payload (gifts, bundles' components…). */
  hidden?: boolean;
};

export type Collection = { handle: string; title: string; description: string; image: string | null; products: string[] };

export const products = catalog as unknown as Product[];
export const collections = collectionData as Collection[];

export const getProduct = (handle: string) => products.find((p) => p.handle === handle);
export const getCollection = (handle: string) => collections.find((c) => c.handle === handle);

const byVariant = new Map<number, { product: Product; variant: Variant }>();
for (const product of products) for (const variant of product.variants) byVariant.set(variant.id, { product, variant });

export const findVariant = (id: number) => byVariant.get(id) ?? null;
