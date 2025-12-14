-- Function to record attendance in a single transaction for speed
CREATE OR REPLACE FUNCTION record_attendance(
  p_student_id UUID,
  p_event_id UUID,
  p_time_period TEXT, -- 'morning' or 'afternoon'
  p_action_type TEXT, -- 'time_in' or 'time_out'
  p_time_in_override TIMESTAMP WITH TIME ZONE DEFAULT NULL, -- Used for creating 'left' records on immediate time_out
  p_client_now TIMESTAMP WITH TIME ZONE DEFAULT NULL -- Optional client-provided timestamp to handle timezone differences
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER -- Run as owner to bypass complex RLS during the function if needed, or stick to invoker if RLS covers it. DEFINER is often faster/safer for strict RPCs.
AS $$
DECLARE
  v_event RECORD;
  v_existing_record RECORD;
  v_new_record RECORD;
  v_current_time TIME;
  -- Use client-provided timestamp when available to avoid timezone skew between client and DB.
  v_now TIMESTAMP WITH TIME ZONE := COALESCE(p_client_now, NOW());
  v_date_check DATE;
  v_start_time TIME;
  v_end_time TIME;
  v_response_message TEXT;
BEGIN
  -- 1. Fetch Event
  SELECT * INTO v_event FROM events WHERE id = p_event_id;
  
  IF v_event IS NULL THEN
    RETURN jsonb_build_object('success', false, 'message', 'Event not found');
  END IF;

  v_current_time := v_now::TIME;
  
  -- 2. Validate Time Windows (Strict Mode)
  -- Logic matches the client-side validation but runs on DB
  IF p_time_period = 'morning' THEN
    IF p_action_type = 'time_in' THEN
      IF v_event.am_in_start IS NOT NULL AND v_event.am_in_end IS NOT NULL THEN
         IF v_current_time < v_event.am_in_start::TIME OR v_current_time > v_event.am_in_end::TIME THEN
           RETURN jsonb_build_object('success', false, 'message', 'Morning Time In is closed (Available: ' || v_event.am_in_start || ' - ' || v_event.am_in_end || ')');
         END IF;
      END IF;
    ELSE -- time_out
      IF v_event.am_out_start IS NOT NULL AND v_event.am_out_end IS NOT NULL THEN
         IF v_current_time < v_event.am_out_start::TIME OR v_current_time > v_event.am_out_end::TIME THEN
           RETURN jsonb_build_object('success', false, 'message', 'Morning Time Out is closed (Available: ' || v_event.am_out_start || ' - ' || v_event.am_out_end || ')');
         END IF;
      END IF;
    END IF;
  ELSIF p_time_period = 'afternoon' THEN
    IF p_action_type = 'time_in' THEN
      IF v_event.pm_in_start IS NOT NULL AND v_event.pm_in_end IS NOT NULL THEN
         IF v_current_time < v_event.pm_in_start::TIME OR v_current_time > v_event.pm_in_end::TIME THEN
           RETURN jsonb_build_object('success', false, 'message', 'Afternoon Time In is closed (Available: ' || v_event.pm_in_start || ' - ' || v_event.pm_in_end || ')');
         END IF;
      END IF;
    ELSE -- time_out
      IF v_event.pm_out_start IS NOT NULL AND v_event.pm_out_end IS NOT NULL THEN
         IF v_current_time < v_event.pm_out_start::TIME OR v_current_time > v_event.pm_out_end::TIME THEN
           RETURN jsonb_build_object('success', false, 'message', 'Afternoon Time Out is closed (Available: ' || v_event.pm_out_start || ' - ' || v_event.pm_out_end || ')');
         END IF;
      END IF;
    END IF;
  END IF;

  -- 3. Check for Existing Record
  SELECT * INTO v_existing_record 
  FROM attendance_records 
  WHERE student_id = p_student_id 
    AND event_id = p_event_id 
    AND time_period = p_time_period 
  ORDER BY time_in DESC 
  LIMIT 1;

  -- 4. Handle Logic
  IF p_action_type = 'time_in' THEN
    IF v_existing_record IS NOT NULL THEN
       IF v_existing_record.time_out IS NOT NULL THEN
         RETURN jsonb_build_object('success', false, 'message', 'Already completed attendance for this session.');
       ELSE
         RETURN jsonb_build_object('success', false, 'message', 'Already timed in.');
       END IF;
    END IF;

    -- Insert Time In
    INSERT INTO attendance_records (student_id, event_id, time_period, status, time_in)
    VALUES (p_student_id, p_event_id, p_time_period, 'present', v_now)
    RETURNING * INTO v_new_record;
    
    RETURN jsonb_build_object('success', true, 'message', 'Time In Recorded', 'data', to_jsonb(v_new_record));

  ELSE -- Time Out
    IF v_existing_record IS NOT NULL THEN
       IF v_existing_record.time_out IS NOT NULL THEN
         RETURN jsonb_build_object('success', false, 'message', 'Already timed out.');
       END IF;

       -- Update Time Out
       UPDATE attendance_records
       SET time_out = v_now, status = 'left'
       WHERE id = v_existing_record.id
       RETURNING * INTO v_new_record;
       
       RETURN jsonb_build_object('success', true, 'message', 'Time Out Recorded', 'data', to_jsonb(v_new_record));
    ELSE
       -- No Time In found. Auto-create "Left" record (Strict one-time scan rule applied here?)
       -- As per previous logic: allow it, but mark time_in as 1 min ago or p_time_in_override
       
       INSERT INTO attendance_records (student_id, event_id, time_period, status, time_in, time_out)
       VALUES (
          p_student_id, 
          p_event_id, 
          p_time_period, 
          'left', 
          COALESCE(p_time_in_override, v_now - interval '1 minute'),
          v_now
       )
       RETURNING * INTO v_new_record;
       
       RETURN jsonb_build_object('success', true, 'message', 'Time Out Recorded (No prior Time In)', 'data', to_jsonb(v_new_record));
    END IF;
  END IF;

EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object('success', false, 'message', 'Database Error: ' || SQLERRM);
END;
$$;
