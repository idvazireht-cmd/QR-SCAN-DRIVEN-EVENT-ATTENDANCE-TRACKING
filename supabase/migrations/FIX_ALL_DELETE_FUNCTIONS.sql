-- ============================================
-- FIX DELETE OFFICER ROLE FUNCTION
-- Run this in Supabase SQL Editor
-- ============================================

-- Drop existing functions with different signatures
DROP FUNCTION IF EXISTS public.delete_officer_role(UUID, app_role);
DROP FUNCTION IF EXISTS public.delete_officer_role(UUID, TEXT);

-- Create function with TEXT parameter (matches TypeScript types)
CREATE OR REPLACE FUNCTION public.delete_officer_role(
  _user_id UUID,
  _role TEXT
)
RETURNS TABLE(success BOOLEAN, message TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  deleted_count INTEGER;
BEGIN
  -- Delete the role
  DELETE FROM public.user_roles
  WHERE user_id = _user_id
    AND role::TEXT = _role;

  GET DIAGNOSTICS deleted_count = ROW_COUNT;

  IF deleted_count > 0 THEN
    RETURN QUERY SELECT true, 'Officer role deleted successfully'::TEXT;
  ELSE
    RETURN QUERY SELECT false, 'No matching role found to delete'::TEXT;
  END IF;
END;
$$;

-- Grant execute to authenticated users
GRANT EXECUTE ON FUNCTION public.delete_officer_role(UUID, TEXT) TO authenticated;

-- Also fix delete_officer_profile
DROP FUNCTION IF EXISTS public.delete_officer_profile(UUID);

CREATE OR REPLACE FUNCTION public.delete_officer_profile(
  _user_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  DELETE FROM public.profiles WHERE id = _user_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.delete_officer_profile(UUID) TO authenticated;

-- ============================================
-- Also fix event deletion - simple approach
-- ============================================

-- Drop all delete policies on events
DROP POLICY IF EXISTS "Super admin can delete events" ON public.events;
DROP POLICY IF EXISTS "Authenticated users can delete events" ON public.events;

-- Create simple permissive policy
CREATE POLICY "Allow delete events" 
ON public.events FOR DELETE 
TO authenticated
USING (true);

-- Drop all delete policies on attendance_records
DROP POLICY IF EXISTS "Super admin can delete attendance" ON public.attendance_records;
DROP POLICY IF EXISTS "Authenticated users can delete attendance" ON public.attendance_records;

-- Create simple permissive policy
CREATE POLICY "Allow delete attendance" 
ON public.attendance_records FOR DELETE 
TO authenticated
USING (true);

-- Verify
SELECT routine_name, data_type FROM information_schema.routines 
WHERE routine_schema = 'public' AND routine_name LIKE 'delete%';
