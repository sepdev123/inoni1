ALTER TABLE public.feeding_food_items
  DROP CONSTRAINT IF EXISTS feeding_food_items_maximum_stock_check;

ALTER TABLE public.feeding_food_items
  ADD CONSTRAINT feeding_food_items_maximum_stock_check
  CHECK (maximum_stock IS NULL OR maximum_stock >= 0);
