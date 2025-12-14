import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/backend/integrations/supabase/client";
import { toast } from "sonner";

export interface Event {
  id: string;
  name: string;
  date: string;
  status: "active" | "completed" | "scheduled";
  total_attendees: number;
  am_in_start?: string | null;
  am_in_end?: string | null;
  am_out_start?: string | null;
  am_out_end?: string | null;
  pm_in_start?: string | null;
  pm_in_end?: string | null;
  pm_out_start?: string | null;
  pm_out_end?: string | null;
  created_at: string;
  updated_at: string;
}

export interface CreateEventInput {
  name: string;
  date: string;
  status?: "active" | "completed" | "scheduled";
  am_in_start?: string | null;
  am_in_end?: string | null;
  am_out_start?: string | null;
  am_out_end?: string | null;
  pm_in_start?: string | null;
  pm_in_end?: string | null;
  pm_out_start?: string | null;
  pm_out_end?: string | null;
}

export const useEvents = () => {
  return useQuery({
    queryKey: ["events"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("events")
        .select("*")
        .order("date", { ascending: false });

      if (error) throw error;
      return data as Event[];
    },
  });
};

export const useActiveEvent = () => {
  return useQuery({
    queryKey: ["activeEvent"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("events")
        .select("*")
        .eq("status", "active")
        .maybeSingle();

      if (error) throw error;
      return data as Event | null;
    },
  });
};

export const useCreateEvent = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: CreateEventInput) => {
      const { data, error } = await supabase
        .from("events")
        .insert({
          name: input.name,
          date: input.date,
          status: input.status || "scheduled",
          am_in_start: input.am_in_start,
          am_in_end: input.am_in_end,
          am_out_start: input.am_out_start,
          am_out_end: input.am_out_end,
          pm_in_start: input.pm_in_start,
          pm_in_end: input.pm_in_end,
          pm_out_start: input.pm_out_start,
          pm_out_end: input.pm_out_end,
        })
        .select()
        .single();

      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["events"] });
      queryClient.invalidateQueries({ queryKey: ["activeEvent"] });
      toast.success("Event created successfully");
    },
    onError: (error: Error) => {
      toast.error(error.message || "Failed to create event");
    },
  });
};

export const useUpdateEventStatus = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ id, status }: { id: string; status: Event["status"] }) => {
      const { data, error } = await supabase
        .from("events")
        .update({ status })
        .eq("id", id)
        .select()
        .single();

      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["events"] });
      queryClient.invalidateQueries({ queryKey: ["activeEvent"] });
      toast.success("Event status updated");
    },
    onError: (error: Error) => {
      toast.error(error.message || "Failed to update event");
    },
  });
};

export interface UpdateEventInput {
  id: string;
  name: string;
  date: string;
  status?: Event["status"];
  am_in_start?: string;
  am_in_end?: string;
  am_out_start?: string;
  am_out_end?: string;
  pm_in_start?: string;
  pm_in_end?: string;
  pm_out_start?: string;
  pm_out_end?: string;
}

export const useUpdateEvent = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: UpdateEventInput) => {
      const { data, error } = await supabase
        .from("events")
        .update({
          name: input.name,
          date: input.date,
          ...(input.status && { status: input.status }),
          am_in_start: input.am_in_start,
          am_in_end: input.am_in_end,
          am_out_start: input.am_out_start,
          am_out_end: input.am_out_end,
          pm_in_start: input.pm_in_start,
          pm_in_end: input.pm_in_end,
          pm_out_start: input.pm_out_start,
          pm_out_end: input.pm_out_end,
        })
        .eq("id", input.id)
        .select()
        .single();

      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["events"] });
      queryClient.invalidateQueries({ queryKey: ["activeEvent"] });
      toast.success("Event updated successfully");
    },
    onError: (error: Error) => {
      toast.error(error.message || "Failed to update event");
    },
  });
};

export const useDeleteEvent = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (id: string) => {
      console.log("Deleting event with direct query...");

      // First, delete all attendance records for this event
      const { error: attendanceError } = await supabase
        .from("attendance_records")
        .delete()
        .eq("event_id", id);

      if (attendanceError) {
        console.error("Delete attendance records error:", attendanceError);
        // Continue anyway - event deletion might still work
      }

      // Now delete the event
      const { data, error } = await supabase
        .from("events")
        .delete()
        .eq("id", id)
        .select();

      if (error) {
        console.error("Delete event error:", error);
        throw new Error(error.message || "Failed to delete event");
      }

      // Verify deletion
      if (!data || data.length === 0) {
        // Check if event still exists
        const { data: checkData } = await supabase
          .from("events")
          .select("id")
          .eq("id", id)
          .maybeSingle();

        if (checkData) {
          throw new Error("Event deletion blocked by security policy. Please contact administrator.");
        }
      }

      return id;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["events"] });
      queryClient.invalidateQueries({ queryKey: ["activeEvent"] });
      queryClient.invalidateQueries({ queryKey: ["all-attendance"] });
      queryClient.invalidateQueries({ queryKey: ["attendance"] });
      toast.success("Event deleted successfully");
    },
    onError: (error: Error) => {
      console.error("Delete event mutation error:", error);
      toast.error(error.message || "Failed to delete event");
    },
  });
};





