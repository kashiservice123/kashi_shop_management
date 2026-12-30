-- Plans are now Free / Silver / Gold; shops and invoices follow the new names.
UPDATE "Plan" SET "name" = 'Free', "price" = 0, "staff" = 2, "sort" = 1 WHERE "name" = 'Basic';
UPDATE "Plan" SET "name" = 'Silver' WHERE "name" = 'Business';
UPDATE "Plan" SET "name" = 'Gold' WHERE "name" = 'Enterprise';
UPDATE "Tenant" SET "plan" = CASE "plan" WHEN 'Basic' THEN 'Free' WHEN 'Business' THEN 'Silver' WHEN 'Enterprise' THEN 'Gold' ELSE "plan" END;
UPDATE "SubscriptionInvoice" SET "plan" = CASE "plan" WHEN 'Basic' THEN 'Free' WHEN 'Business' THEN 'Silver' WHEN 'Enterprise' THEN 'Gold' ELSE "plan" END;
ALTER TABLE "Tenant" ALTER COLUMN "plan" SET DEFAULT 'Silver';
