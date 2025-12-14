-- Revamp time window columns to support distinct In/Out windows
-- First, drop the old generic columns if they exist to avoid confusion
ALTER TABLE events 
DROP COLUMN IF EXISTS am_start,
DROP COLUMN IF EXISTS am_end,
DROP COLUMN IF EXISTS pm_start,
DROP COLUMN IF EXISTS pm_end;

-- Add granular columns for Morning Session
ALTER TABLE events 
ADD COLUMN IF NOT EXISTS am_in_start TIME WITHOUT TIME ZONE,
ADD COLUMN IF NOT EXISTS am_in_end TIME WITHOUT TIME ZONE,
ADD COLUMN IF NOT EXISTS am_out_start TIME WITHOUT TIME ZONE,
ADD COLUMN IF NOT EXISTS am_out_end TIME WITHOUT TIME ZONE;

-- Add granular columns for Afternoon Session
ALTER TABLE events 
ADD COLUMN IF NOT EXISTS pm_in_start TIME WITHOUT TIME ZONE,
ADD COLUMN IF NOT EXISTS pm_in_end TIME WITHOUT TIME ZONE,
ADD COLUMN IF NOT EXISTS pm_out_start TIME WITHOUT TIME ZONE,
ADD COLUMN IF NOT EXISTS pm_out_end TIME WITHOUT TIME ZONE;

-- Comments for clarity
COMMENT ON COLUMN events.am_in_start IS 'Start of Morning Time In window';
COMMENT ON COLUMN events.am_in_end IS 'End of Morning Time In window';
COMMENT ON COLUMN events.am_out_start IS 'Start of Morning Time Out window';
COMMENT ON COLUMN events.am_out_end IS 'End of Morning Time Out window';

COMMENT ON COLUMN events.pm_in_start IS 'Start of Afternoon Time In window';
COMMENT ON COLUMN events.pm_in_end IS 'End of Afternoon Time In window';
COMMENT ON COLUMN events.pm_out_start IS 'Start of Afternoon Time Out window';
COMMENT ON COLUMN events.pm_out_end IS 'End of Afternoon Time Out window';
