-- Reopen needs its own activity event (REOPEN rows in the 8 Dec test programme). The earlier
-- reopen_thing logged 'reopened', which the enum did not contain, so every Reopen failed.
-- This is a separate file because a new enum value cannot be used in the transaction that adds it.
ALTER TYPE public.activity_event ADD VALUE IF NOT EXISTS 'reopened';
