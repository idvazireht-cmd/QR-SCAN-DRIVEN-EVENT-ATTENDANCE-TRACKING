-- ============================================
-- FIX DELETE EVENT FUNCTION - AUTHENTICATION FIX
-- ============================================
-- Run this in Supabase SQL Editor

-- Drop the old function
DROP FUNCTION IF EXISTS public.delete_event(UUID);

-- Create function with SECURITY INVOKER to preserve auth context
CREATE OR REPLACE FUNCTION public.delete_event(_event_id UUID)
RETURNS TABLE(success BOOLEAN, message TEXT)
LANGUAGE plpgsql
SECURITY INVOKER  -- Use INVOKER to preserve auth.uid() context
SET search_path = public
AS $$
DECLARE
  deleted_count INTEGER;
  v_user_id UUID;
BEGIN
  -- Get the authenticated user ID
  v_user_id := auth.uid();
  
  -- Check if user is authenticated
  IF v_user_id IS NULL THEN
    RETURN QUERY SELECT false, 'User must be authenticated'::TEXT;
    RETURN;
  END IF;

  -- Check if user has super_admin role
  IF NOT EXISTS (
    SELECT 1 FROM public.user_roles 
    WHERE user_id = v_user_id 
    AND role = 'super_admin'
  ) THEN
    RETURN QUERY SELECT false, 'Only super admins can delete events'::TEXT;
    RETURN;
  END IF;

  -- First delete all attendance records for this event
  DELETE FROM public.attendance_records WHERE event_id = _event_id;

  -- Delete the event
  DELETE FROM public.events WHERE id = _event_id;

  -- Get the number of rows deleted
  GET DIAGNOSTICS deleted_count = ROW_COUNT;

  -- Verify deletion
  IF deleted_count = 0 THEN
    RETURN QUERY SELECT false, 'Event not found or already deleted'::TEXT;
    RETURN;
  END IF;

  -- Success
  RETURN QUERY SELECT true, 'Event deleted successfully'::TEXT;
END;
$$;

-- Grant execute permission to authenticated users
GRANT EXECUTE ON FUNCTION public.delete_event(UUID) TO authenticated;

-- Also add the RLS policy for direct deletion as backup
DROP POLICY IF EXISTS "Super admin can delete events" ON public.events;
CREATE POLICY "Super admin can delete events" 
ON public.events 
FOR DELETE 
USING (
  EXISTS (
    SELECT 1 FROM public.user_roles 
    WHERE user_id = auth.uid() 
    AND role = 'super_admin'
  )
);

-- Add DELETE policy for attendance_records too
DROP POLICY IF EXISTS "Super admin can delete attendance" ON public.attendance_records;
CREATE POLICY "Super admin can delete attendance" 
ON public.attendance_records 
FOR DELETE 
USING (
  EXISTS (
    SELECT 1 FROM public.user_roles 
    WHERE user_id = auth.uid() 
    AND role = 'super_admin'
  )
);

-- Verify function was created
SELECT routine_name, security_type
FROM information_schema.routines 
WHERE routine_schema = 'public' 
AND routine_name = 'delete_event';
