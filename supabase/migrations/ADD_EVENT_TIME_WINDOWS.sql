-- Add time window columns to events table
ALTER TABLE events 
ADD COLUMN IF NOT EXISTS am_start TIME WITHOUT TIME ZONE,
ADD COLUMN IF NOT EXISTS am_end TIME WITHOUT TIME ZONE,
ADD COLUMN IF NOT EXISTS pm_start TIME WITHOUT TIME ZONE,
ADD COLUMN IF NOT EXISTS pm_end TIME WITHOUT TIME ZONE;

-- Comment on columns for clarity
COMMENT ON COLUMN events.am_start IS 'Start time for Morning session (e.g. 07:00:00)';
COMMENT ON COLUMN events.am_end IS 'End time for Morning session (e.g. 12:00:00)';
COMMENT ON COLUMN events.pm_start IS 'Start time for Afternoon session (e.g. 13:00:00)';
COMMENT ON COLUMN events.pm_end IS 'End time for Afternoon session (e.g. 17:00:00)';
