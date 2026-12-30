CREATE INDEX `imports_pending` ON `imports` (`created_at`) WHERE "imports"."status" = 'pending';--> statement-breakpoint
CREATE INDEX `invite_redemptions_unconfirmed` ON `invite_redemptions` (`held_until`) WHERE "invite_redemptions"."confirmed_at" IS NULL;--> statement-breakpoint
CREATE INDEX `moderation_actions_action` ON `moderation_actions` (`action`,`created_at`) WHERE "moderation_actions"."action" IN ('remove', 'takedown', 'withdrawn');--> statement-breakpoint
CREATE INDEX `products_created_by` ON `products` (`created_by`);--> statement-breakpoint
CREATE INDEX `reactions_user` ON `reactions` (`user_id`);--> statement-breakpoint
CREATE INDEX `runs_weather_failed` ON `runs` (`weather_status`) WHERE "runs"."weather_status" = 'failed';--> statement-breakpoint
CREATE INDEX `wardrobe_screening_pending` ON `wardrobe_items` (`visibility`) WHERE "wardrobe_items"."visibility" = 'pending';--> statement-breakpoint
CREATE INDEX `account_user_id` ON `account` (`user_id`);