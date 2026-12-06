-- Personal profile of every login (Root Administrator and organisation users):
-- phone, job title, photo and the language the portal and the help assistant use.
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "phone" text;
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "jobTitle" text;
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "photoPath" text;
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "language" text NOT NULL DEFAULT 'en';
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "helpLanguage" text;
