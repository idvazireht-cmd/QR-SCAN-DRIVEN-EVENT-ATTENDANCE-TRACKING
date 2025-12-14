import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/backend/integrations/supabase/client";
import { toast } from "sonner";
import { Event } from "./useEvents";

export interface AttendanceRecord {
  id: string;
  student_id: string;
  event_id: string;
  time_in: string;
  time_out: string | null;
  status: "Incomplete" | "Completed";
  time_period?: "morning" | "afternoon";
  created_at: string;
  students?: {
    name: string;
    student_id: string;
    department: string;
    program: string;
  };
}

export const useAttendanceByEvent = (eventId: string | null) => {
  return useQuery({
    queryKey: ["attendance", eventId],
    queryFn: async () => {
      if (!eventId) return [];

      const { data, error } = await supabase
        .from("attendance_records")
        .select(`
          *,
          students (
            name,
            student_id,
            department,
            program
          )
        `)
        .eq("event_id", eventId)
        .order("time_in", { ascending: false });

      if (error) throw error;
      return data as AttendanceRecord[];
    },
    enabled: !!eventId,
  });
};

export const useRecordAttendance = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      studentId,
      eventId,
      timePeriod = "morning",
      actionType = "time_in"
    }: {
      studentId: string;
      eventId: string;
      timePeriod?: "morning" | "afternoon";
      actionType?: "time_in" | "time_out";
    }) => {
      // Try calling the optimized RPC with client timestamp to avoid timezone skew.
      const callRpc = async (withClientNow: boolean) => {
        const params: any = {
          p_student_id: studentId,
          p_event_id: eventId,
          p_time_period: timePeriod,
          p_action_type: actionType,
        };

        if (withClientNow) params.p_client_now = new Date().toISOString();

        return await supabase.rpc("record_attendance", params);
      };

      // First try with client timestamp
      let res = await callRpc(true);

      // If the function signature on the DB doesn't accept p_client_now, retry without it
      if (res.error && res.error.message && /record_attendance/.test(res.error.message)) {
        res = await callRpc(false);
      }

      const { data, error } = res;

      if (error) {
        console.error("Supabase RPC Error:", error);
        console.error("Error details:", JSON.stringify(error, null, 2));
        throw new Error(error.message || "Database error while recording attendance");
      }

      const result = data as { success: boolean; message: string; data?: any };

      if (!result.success) {
        console.error("RPC returned failure:", result);
        throw new Error(result.message);
      }

      return { action: actionType, data: result.data };
    },
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["attendance"] });
      // We don't necessarily need to invalidate events every time, reduces load
      // queryClient.invalidateQueries({ queryKey: ["events"] });
    },
    onError: (error: Error) => {
      // Toast is handled in Scanner.tsx usually
    },
  });
};






