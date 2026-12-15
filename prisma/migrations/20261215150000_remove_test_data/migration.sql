-- One-time cleanup requested by the owner before launch: removes every test record.
-- Kept: staff accounts, merchant 'merch_1' with its agreement, courier 'drv_1',
-- service zones, pricing and payment settings.
-- Children are deleted before their parents.
DELETE FROM "ComplaintReply";
DELETE FROM "Complaint";
DELETE FROM "RefundRequest";
DELETE FROM "PaymentTransaction";
DELETE FROM "OrderTimelineEvent";
DELETE FROM "Order";
DELETE FROM "SavedAddress";
DELETE FROM "Customer";
DELETE FROM "MerchantMessage";
DELETE FROM "MaintenanceReport";
DELETE FROM "LeaveRequest";
DELETE FROM "Courier" WHERE "id" <> 'drv_1';
DELETE FROM "AuditLog";
DELETE FROM "IdempotencyKey";
