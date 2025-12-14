-- ============================================
-- COMPLETE FIX FOR EVENT AND ATTENDANCE DELETION
-- Run this in Supabase SQL Editor
-- ============================================

-- Enable RLS on both tables if not already
ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_records ENABLE ROW LEVEL SECURITY;

-- =====================
-- EVENTS TABLE POLICIES
-- =====================

-- Allow everyone to view events
DROP POLICY IF EXISTS "Anyone can view events" ON public.events;
CREATE POLICY "Anyone can view events" 
ON public.events FOR SELECT 
USING (true);

-- Allow authenticated users to insert events
DROP POLICY IF EXISTS "Authenticated can insert events" ON public.events;
CREATE POLICY "Authenticated can insert events" 
ON public.events FOR INSERT 
TO authenticated
WITH CHECK (true);

-- Allow authenticated users to update events  
DROP POLICY IF EXISTS "Authenticated can update events" ON public.events;
CREATE POLICY "Authenticated can update events"
ON public.events FOR UPDATE
TO authenticated
USING (true)
WITH CHECK (true);

-- Allow super_admin to delete events
DROP POLICY IF EXISTS "Super admin can delete events" ON public.events;
CREATE POLICY "Super admin can delete events" 
ON public.events FOR DELETE 
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.user_roles 
    WHERE user_id = auth.uid() 
    AND role = 'super_admin'
  )
);

-- =============================
-- ATTENDANCE_RECORDS POLICIES
-- =============================

-- Allow authenticated to view attendance
DROP POLICY IF EXISTS "Authenticated can view attendance" ON public.attendance_records;
CREATE POLICY "Authenticated can view attendance"
ON public.attendance_records FOR SELECT
TO authenticated
USING (true);

-- Allow authenticated to insert attendance
DROP POLICY IF EXISTS "Authenticated can insert attendance" ON public.attendance_records;
CREATE POLICY "Authenticated can insert attendance"
ON public.attendance_records FOR INSERT
TO authenticated
WITH CHECK (true);

-- Allow authenticated to update attendance
DROP POLICY IF EXISTS "Authenticated can update attendance" ON public.attendance_records;
CREATE POLICY "Authenticated can update attendance"
ON public.attendance_records FOR UPDATE
TO authenticated
USING (true)
WITH CHECK (true);

-- Allow super_admin to delete attendance records
DROP POLICY IF EXISTS "Super admin can delete attendance" ON public.attendance_records;
CREATE POLICY "Super admin can delete attendance" 
ON public.attendance_records FOR DELETE 
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.user_roles 
    WHERE user_id = auth.uid() 
    AND role = 'super_admin'
  )
);

-- Verify policies
SELECT tablename, policyname, cmd FROM pg_policies 
WHERE tablename IN ('events', 'attendance_records')
ORDER BY tablename, cmd;
