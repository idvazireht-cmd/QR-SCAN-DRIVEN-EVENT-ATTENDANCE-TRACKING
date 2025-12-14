import { useState, useEffect, useMemo } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Html5Qrcode } from "html5-qrcode";
import { ScanLine, CheckCircle, XCircle, Camera, Clock, LogIn, LogOut, AlertCircle, Calendar } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/frontend/components/ui/card";
import { Button } from "@/frontend/components/ui/button";
import { Badge } from "@/frontend/components/ui/badge";
import { Label } from "@/frontend/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/frontend/components/ui/radio-group";
import { Alert, AlertDescription } from "@/frontend/components/ui/alert";
import { useActiveEvent, useEvents, Event } from "@/backend/hooks/useEvents";
import { useRecordAttendance } from "@/backend/hooks/useAttendance";
import { useStudents, Student } from "@/backend/hooks/useStudents";
import { useAuth } from "@/frontend/contexts/AuthContext";
import { supabase } from "@/backend/integrations/supabase/client";
import { toast } from "sonner";
import { useNavigate } from "react-router-dom";
import { HashTable } from "@/shared/utils/dataStructures/HashTable";
import { Queue } from "@/shared/utils/dataStructures/Queue";
import { format } from "date-fns";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/frontend/components/ui/select";

interface ScanResult {
  success: boolean;
  student?: {
    name: string;
    studentId: string;
    department: string;
    program: string;
  };
  message: string;
  timestamp?: string;
}

const Scanner = () => {
  const { user, userRole } = useAuth();
  const navigate = useNavigate();
  const isOfficer = userRole === "rotc_officer" || userRole === "usc_officer";
  const [scanning, setScanning] = useState(false);
  const [scanResult, setScanResult] = useState<ScanResult | null>(null);
  const [html5QrCode, setHtml5QrCode] = useState<Html5Qrcode | null>(null);
  const [scanQueue] = useState(() => new Queue<string>()); // Queue for managing scan operations
  const [timePeriod, setTimePeriod] = useState<"morning" | "afternoon">("morning");
  const [actionType, setActionType] = useState<"time_in" | "time_out">("time_in");
  const [lastScannedCode, setLastScannedCode] = useState<string>("");
  const [isProcessing, setIsProcessing] = useState(false);
  const [hasAccess, setHasAccess] = useState<boolean | null>(null);
  const [selectedEventId, setSelectedEventId] = useState<string>("");
  const [currentTime, setCurrentTime] = useState(new Date());

  const { data: activeEvent, isLoading: eventLoading } = useActiveEvent();
  const { data: events = [], isLoading: eventsLoading } = useEvents();
  const { data: students } = useStudents();
  const recordAttendance = useRecordAttendance();

  // Update clock every second
  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Get the selected event object
  const selectedEvent = useMemo(() => {
    if (!selectedEventId) return activeEvent || null;
    return events.find((e) => e.id === selectedEventId) || null;
  }, [selectedEventId, events, activeEvent]);

  // Calculate time remaining and session status
  const sessionStatus = useMemo(() => {
    if (!selectedEvent) return { isOpen: false, message: "No Event Selected", timeLeft: null, type: null, period: null };

    const formatTime = (timeStr: string) => {
      const [hours, minutes] = timeStr.split(":").map(Number);

      const date = new Date(
        currentTime.getFullYear(),
        currentTime.getMonth(),
        currentTime.getDate(),
        hours,
        minutes,
        0,
        0
      );

      return date;
    };


    // Define all possible windows
    const windows = [
      { period: "morning", type: "time_in", start: selectedEvent.am_in_start, end: selectedEvent.am_in_end, label: "AM Time In" },
      { period: "morning", type: "time_out", start: selectedEvent.am_out_start, end: selectedEvent.am_out_end, label: "AM Time Out" },
      { period: "afternoon", type: "time_in", start: selectedEvent.pm_in_start, end: selectedEvent.pm_in_end, label: "PM Time In" },
      { period: "afternoon", type: "time_out", start: selectedEvent.pm_out_start, end: selectedEvent.pm_out_end, label: "PM Time Out" },
    ];

    // Find the current active window
    let activeWindow = null;
    let nextWindow = null;

    for (const window of windows) {
      if (!window.start || !window.end) continue;

      const start = formatTime(window.start);
      const end = formatTime(window.end);

      if (currentTime >= start && currentTime <= end) {
        activeWindow = { ...window, endObj: end };
        break;
      }

      if (currentTime < start) {
        if (!nextWindow || start < nextWindow.startObj!) {
          nextWindow = { ...window, startObj: start };
        }
      }
    }

    if (activeWindow) {
      const diff = activeWindow.endObj.getTime() - currentTime.getTime();
      const minutes = Math.floor((diff / 1000 / 60) % 60);
      const hours = Math.floor((diff / (1000 * 60 * 60)) % 24);
      const seconds = Math.floor((diff / 1000) % 60);

      return {
        isOpen: true,
        message: `${activeWindow.label} Active`,
        timeLeft: `${hours > 0 ? `${hours}h ` : ""}${minutes}m ${seconds}s`,
        type: activeWindow.type as "time_in" | "time_out",
        period: activeWindow.period as "morning" | "afternoon"
      };
    }

    if (nextWindow) {
      return {
        isOpen: false,
        message: `Next: ${nextWindow.label} at ${format(nextWindow.startObj!, "h:mm a")}`,
        timeLeft: null,
        type: null,
        period: null
      };
    }

    return { isOpen: false, message: "No Active Session", timeLeft: null, type: null, period: null };
  }, [selectedEvent, currentTime]);

  useEffect(() => {
    // Sync state with auto-detected session
    if (sessionStatus.isOpen && sessionStatus.period && sessionStatus.type) {
      setTimePeriod(sessionStatus.period);
      setActionType(sessionStatus.type);
    }
  }, [sessionStatus]);

  // Set default event: first check if officer has event from PIN, then use active event
  useEffect(() => {
    if (!isOfficer) {
      // For non-officers, just use active event
      if (activeEvent && !selectedEventId) {
        setSelectedEventId(activeEvent.id);
      }
      return;
    }

    // For officers: check if they logged in with PIN and have event_id stored
    const officerEventId = sessionStorage.getItem("officerEventId");
    if (officerEventId && !selectedEventId) {
      // Verify the event still exists and is valid
      const event = events.find(e => e.id === officerEventId);
      if (event) {
        setSelectedEventId(officerEventId);
        return;
      }
    }

    // If no event from PIN, try to fetch it again (in case function wasn't called during login)
    if (!officerEventId && !selectedEventId && events.length > 0) {
      // Try to get event from PIN via RPC call
      const officerPin = sessionStorage.getItem("officerPin");
      const officerRole = sessionStorage.getItem("officerRole");

      if (officerPin && officerRole) {
        // Use type assertion since function may not be in types yet
        (supabase.rpc as any)("get_event_from_pin", {
          _pin: officerPin,
          _role: officerRole as "rotc_officer" | "usc_officer"
        }).then(({ data: eventId, error }: { data: string | null; error: any }) => {
          // Handle 404 or other errors gracefully
          if (error) {
            console.warn("get_event_from_pin function not found or error:", error);
            // Fallback to active event immediately
            if (activeEvent) {
              setSelectedEventId(activeEvent.id);
            }
            return;
          }

          if (eventId && typeof eventId === 'string') {
            sessionStorage.setItem("officerEventId", eventId);
            const event = events.find(e => e.id === eventId);
            if (event) {
              setSelectedEventId(eventId);
              return;
            }
          }

          // Fallback to active event
          if (activeEvent) {
            setSelectedEventId(activeEvent.id);
          }
        }).catch((err: any) => {
          // Catch any unexpected errors
          console.error("Error calling get_event_from_pin:", err);
          // Fallback to active event
          if (activeEvent) {
            setSelectedEventId(activeEvent.id);
          }
        });
      } else if (activeEvent) {
        // No PIN stored, use active event
        setSelectedEventId(activeEvent.id);
      }
    } else if (activeEvent && !selectedEventId) {
      // Fallback to active event
      setSelectedEventId(activeEvent.id);
    }
  }, [activeEvent, selectedEventId, events, isOfficer]);

  // Check if user has officer role access (including super_admin)
  useEffect(() => {
    const checkAccess = async () => {
      // First check if user logged in via PIN (stored in sessionStorage)
      const officerRole = sessionStorage.getItem("officerRole");
      if (officerRole === "rotc_officer" || officerRole === "usc_officer") {
        setHasAccess(true);
        return;
      }

      // Then check userRole from context (for officers logged in with password)
      if (userRole === "rotc_officer" || userRole === "usc_officer" || userRole === "super_admin") {
        setHasAccess(true);
        return;
      }

      if (!user) {
        setHasAccess(false);
        return;
      }

      // Finally, check database directly as fallback
      const { data, error } = await supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", user.id)
        .in("role", ["rotc_officer", "usc_officer", "super_admin"] as any[])
        .maybeSingle();

      if (error) {
        console.error("Error checking officer role:", error);
        setHasAccess(false);
        return;
      }

      if (data) {
        setHasAccess(true);
      } else {
        setHasAccess(false);
        toast.error("Access denied. You no longer have officer privileges.");
        setTimeout(() => {
          navigate("/");
        }, 2000);
      }
    };

    checkAccess();

    // Check access periodically (every 30 seconds) to catch role deletions
    const interval = setInterval(checkAccess, 30000);

    return () => clearInterval(interval);
  }, [user, userRole, navigate]);

  // Create HashTable for O(1) student lookup by QR code
  const studentHashTable = useMemo(() => {
    const hashTable = new HashTable<string, Student>();
    if (students) {
      students.forEach((student) => {
        hashTable.set(student.qr_code, student);
        hashTable.set(student.id, student);
      });
    }
    return hashTable;
  }, [students]);

  useEffect(() => {
    return () => {
      if (html5QrCode?.isScanning) {
        html5QrCode.stop();
      }
    };
  }, [html5QrCode]);

  const startScanning = async () => {
    try {
      const qrCodeScanner = new Html5Qrcode("qr-reader");
      setHtml5QrCode(qrCodeScanner);

      // Detect if device is mobile
      const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent) ||
        (navigator.maxTouchPoints > 0 && window.innerWidth < 768);

      // Mobile: use back camera ("environment"), Desktop: use webcam ("user")
      const facingMode = isMobile ? "environment" : "user";

      await qrCodeScanner.start(
        { facingMode },
        {
          fps: 10,
          qrbox: { width: 250, height: 250 },
        },
        async (decodedText) => {
          // Prevent duplicate scans within 2 seconds
          if (decodedText === lastScannedCode || isProcessing) {
            return;
          }

          setIsProcessing(true);
          setLastScannedCode(decodedText);
          await handleScan(decodedText);

          // Reset after 2 seconds to allow scanning the same code again
          setTimeout(() => {
            setLastScannedCode("");
            setIsProcessing(false);
          }, 2000);
        },
        () => {
          // Error callback - ignore scan errors
        }
      );

      setScanning(true);
    } catch (err) {
      console.error("Error starting scanner:", err);
      toast.error("Unable to access camera. Please check permissions.");
    }
  };

  const stopScanning = () => {
    if (html5QrCode?.isScanning) {
      html5QrCode.stop();
      setScanning(false);
    }
  };

  // Audio feedback
  const playBeep = () => {
    const audio = new Audio("data:audio/wav;base64,UklGRl9vT19XQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YU");
    audio.play().catch(e => console.log("Audio play failed", e));
  };

  const handleScan = async (qrCode: string) => {
    if (!selectedEvent) {
      toast.error("Please select an event first");
      return;
    }

    // Immediate feedback
    playBeep();

    // Add to queue for processing
    scanQueue.enqueue(qrCode);

    // Use HashTable for O(1) lookup instead of database query
    const student = studentHashTable.get(qrCode);

    if (!student) {
      // Fallback to database if not in hash table
      const { data: dbStudent, error } = await supabase
        .from("students")
        .select("*")
        .eq("qr_code", qrCode)
        .maybeSingle();

      if (error || !dbStudent) {
        setScanResult({
          success: false,
          message: "Invalid QR Code. Student not found in database.",
        });
        toast.error("Invalid QR Code");
        setTimeout(() => setScanResult(null), 3000);
        scanQueue.dequeue(); // Remove from queue
        return;
      }

      // Add to hash table for future lookups
      studentHashTable.set(qrCode, dbStudent);
      await processScan(dbStudent);
      scanQueue.dequeue();
      return;
    }

    await processScan(student);
    scanQueue.dequeue();
  };

  const processScan = async (student: Student) => {
    if (!selectedEvent) return;

    try {
      // Record attendance with time period and explicit action type
      await recordAttendance.mutateAsync({
        studentId: student.id,
        eventId: selectedEvent.id,
        timePeriod: timePeriod,
        actionType: actionType,
      });

      const periodLabel = timePeriod === "morning" ? "AM" : "PM";
      const message = actionType === "time_in"
        ? `${periodLabel} Time In Recorded`
        : `${periodLabel} Time Out Recorded`;

      // Get current date and time
      const now = new Date();
      const dateTime = format(now, "MMMM d, yyyy 'at' h:mm:ss a");

      setScanResult({
        success: true,
        student: {
          name: student.name,
          studentId: student.student_id,
          department: student.department,
          program: student.program,
        },
        message,
        timestamp: dateTime,
      });

      toast.success(`${student.name} - ${message}`);
      // Auto-hide result after 3 seconds, but keep scanner running
      setTimeout(() => setScanResult(null), 3000);

    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : "Failed to record attendance";

      // Check if this is an "Already timed in" error - show it as info, not error
      if (errorMessage.toLowerCase().includes("already timed in") ||
        errorMessage.toLowerCase().includes("already completed")) {

        // Try to fetch the existing attendance record to show the original time
        try {
          const { data: existingRecord } = await supabase
            .from("attendance_records")
            .select("time_in, time_out")
            .eq("student_id", student.id)
            .eq("event_id", selectedEvent.id)
            .eq("time_period", timePeriod)
            .order("time_in", { ascending: false })
            .limit(1)
            .maybeSingle();

          const originalTime = existingRecord?.time_in
            ? format(new Date(existingRecord.time_in), "h:mm:ss a")
            : null;

          const periodLabel = timePeriod === "morning" ? "AM" : "PM";
          const infoMessage = originalTime
            ? `Already Timed In at ${originalTime}`
            : `Already Timed In for ${periodLabel} Session`;

          setScanResult({
            success: true, // Show as success/info, not error
            student: {
              name: student.name,
              studentId: student.student_id,
              department: student.department,
              program: student.program,
            },
            message: infoMessage,
            timestamp: existingRecord?.time_in
              ? format(new Date(existingRecord.time_in), "MMMM d, yyyy 'at' h:mm:ss a")
              : undefined,
          });

          toast.info(`${student.name} - ${infoMessage}`);
          setTimeout(() => setScanResult(null), 3000);
          return;
        } catch {
          // If fetching fails, show the original error message
        }
      }

      // Show toast with the actual error for debugging
      toast.error(errorMessage);
      console.error("Attendance recording error:", error);

      setScanResult({
        success: false,
        student: {
          name: student.name,
          studentId: student.student_id,
          department: student.department,
          program: student.program,
        },
        message: errorMessage,
      });

      // Auto-hide error result after 5 seconds (longer for reading error)
      setTimeout(() => setScanResult(null), 5000);
    }
  };

  // Show access denied if user doesn't have officer role
  if (hasAccess === false) {
    return (
      <div className="max-w-4xl mx-auto space-y-6">
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>
            <div className="space-y-2">
              <p className="font-semibold">Access Denied</p>
              <p>You no longer have officer privileges to access the scanner.</p>
              <p className="text-sm">Redirecting to login...</p>
            </div>
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  // Show loading while checking access
  if (hasAccess === null) {
    return (
      <div className="max-w-4xl mx-auto space-y-6">
        <Card>
          <CardContent className="py-8">
            <div className="text-center text-muted-foreground">Verifying access...</div>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <motion.div
        initial={{ opacity: 0, y: -20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5 }}
      >
        <Card className="border-l-4 border-l-success">
          <CardHeader>
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <ScanLine className="h-6 w-6 text-success" />
                  QR Code Scanner
                </CardTitle>
                <CardDescription className="mt-1">
                  {isOfficer
                    ? "Scan student IDs to record attendance."
                    : "Select an event and scan student IDs"}
                </CardDescription>
              </div>
              <div className="flex flex-col items-end text-right">
                <div className="flex items-center gap-2 text-2xl font-bold font-mono text-primary">
                  <Clock className="h-5 w-5" />
                  {format(currentTime, "h:mm:ss a")}
                </div>
                <div className="text-sm text-muted-foreground font-medium">
                  {format(currentTime, "EEEE, MMMM d, yyyy")}
                </div>
                {selectedEvent && sessionStatus.timeLeft && (
                  <Badge variant="outline" className="mt-1 font-mono bg-warning/10 text-warning-foreground border-warning/20 animate-pulse">
                    Time Remaining: {sessionStatus.timeLeft}
                  </Badge>
                )}
                {selectedEvent && !sessionStatus.isOpen && (
                  <Badge variant="destructive" className="mt-1">
                    {sessionStatus.message}
                  </Badge>
                )}
                {selectedEvent && sessionStatus.isOpen && !sessionStatus.timeLeft && (
                  <Badge variant="secondary" className="mt-1 bg-success/10 text-success border-success/20">
                    {sessionStatus.message}
                  </Badge>
                )}
              </div>
            </div>

            {!isOfficer && (
              <div className="mt-4 space-y-2">
                <Label htmlFor="event-select">Select Event</Label>
                <Select
                  value={selectedEventId}
                  onValueChange={setSelectedEventId}
                  disabled={eventsLoading}
                >
                  <SelectTrigger id="event-select" className="w-full">
                    <SelectValue placeholder={eventsLoading ? "Loading events..." : "Select an event"} />
                  </SelectTrigger>
                  <SelectContent>
                    {events.map((event) => (
                      <SelectItem key={event.id} value={event.id}>
                        <div className="flex items-center justify-between w-full">
                          <span>{event.name}</span>
                          <Badge
                            variant={
                              event.status === "active"
                                ? "default"
                                : event.status === "completed"
                                  ? "secondary"
                                  : "outline"
                            }
                            className={`ml-2 ${event.status === "active" ? "bg-success text-white" : ""
                              }`}
                          >
                            {event.status}
                          </Badge>
                        </div>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {selectedEvent && (
                  <p className="text-sm text-muted-foreground">
                    Selected: <strong>{selectedEvent.name}</strong>
                    <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {(selectedEvent.am_in_start || selectedEvent.am_in_end) && (
                        <div className="flex flex-col text-xs bg-muted/50 p-2 rounded">
                          <span className="font-semibold text-primary">AM Session</span>
                          <div className="grid grid-cols-[30px_1fr] gap-1 mt-1">
                            <span className="opacity-70">In:</span>
                            <span>{selectedEvent.am_in_start ? format(new Date(`2000-01-01T${selectedEvent.am_in_start}`), "h:mm a") : "?"} - {selectedEvent.am_in_end ? format(new Date(`2000-01-01T${selectedEvent.am_in_end}`), "h:mm a") : "?"}</span>
                            <span className="opacity-70">Out:</span>
                            <span>{selectedEvent.am_out_start ? format(new Date(`2000-01-01T${selectedEvent.am_out_start}`), "h:mm a") : "?"} - {selectedEvent.am_out_end ? format(new Date(`2000-01-01T${selectedEvent.am_out_end}`), "h:mm a") : "?"}</span>
                          </div>
                        </div>
                      )}
                      {(selectedEvent.pm_in_start || selectedEvent.pm_in_end) && (
                        <div className="flex flex-col text-xs bg-muted/50 p-2 rounded">
                          <span className="font-semibold text-primary">PM Session</span>
                          <div className="grid grid-cols-[30px_1fr] gap-1 mt-1">
                            <span className="opacity-70">In:</span>
                            <span>{selectedEvent.pm_in_start ? format(new Date(`2000-01-01T${selectedEvent.pm_in_start}`), "h:mm a") : "?"} - {selectedEvent.pm_in_end ? format(new Date(`2000-01-01T${selectedEvent.pm_in_end}`), "h:mm a") : "?"}</span>
                            <span className="opacity-70">Out:</span>
                            <span>{selectedEvent.pm_out_start ? format(new Date(`2000-01-01T${selectedEvent.pm_out_start}`), "h:mm a") : "?"} - {selectedEvent.pm_out_end ? format(new Date(`2000-01-01T${selectedEvent.pm_out_end}`), "h:mm a") : "?"}</span>
                          </div>
                        </div>
                      )}
                    </div>
                  </p>
                )}
              </div>
            )}
            {isOfficer && selectedEvent && (
              <div className="mt-4">
                <p className="text-sm text-muted-foreground">
                  Event: <strong>{selectedEvent.name}</strong>
                </p>
              </div>
            )}
            {isOfficer && !selectedEvent && !eventsLoading && (
              <div className="mt-4">
                <p className="text-sm text-destructive">
                  No event found for your PIN. Please contact your supervisor.
                </p>
              </div>
            )}
          </CardHeader>
        </Card>
      </motion.div>

      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, delay: 0.2 }}
      >
        <Card className="overflow-hidden">
          <CardContent className="p-0">
            <div className="relative bg-primary/5 aspect-square max-w-md mx-auto">
              <div
                id="qr-reader"
                className={`w-full h-full ${scanning ? "block" : "hidden"}`}
                style={{ minHeight: "300px" }}
              />

              {!scanning && !scanResult && (
                <div className="absolute inset-0 flex items-center justify-center">
                  <div className="text-center space-y-4">
                    <div className="mx-auto w-24 h-24 bg-gradient-scan rounded-full flex items-center justify-center shadow-glow animate-pulse-glow">
                      <Camera className="h-12 w-12 text-primary" />
                    </div>
                    <p className="text-muted-foreground">Ready to scan</p>
                  </div>
                </div>
              )}

              {scanning && (
                <div className="absolute inset-0 pointer-events-none">
                  <div className="absolute inset-0 border-4 border-accent/30 rounded-lg">
                    <div className="absolute top-0 left-0 right-0 h-1 bg-accent animate-scan-line" />
                  </div>
                </div>
              )}

              <AnimatePresence>
                {scanResult && (
                  <motion.div
                    initial={{ opacity: 0, scale: 0.8 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.8 }}
                    className="absolute inset-0 flex items-center justify-center bg-background/95 backdrop-blur-sm z-10"
                  >
                    <div className="text-center space-y-4 p-6">
                      {scanResult.success ? (
                        <>
                          <motion.div
                            initial={{ scale: 0 }}
                            animate={{ scale: 1 }}
                            transition={{ type: "spring", stiffness: 200 }}
                          >
                            <CheckCircle className="h-20 w-20 text-success mx-auto" />
                          </motion.div>
                          <Badge className="bg-success text-success-foreground text-lg px-4 py-2">
                            {scanResult.message}
                          </Badge>
                          {scanResult.student && (
                            <div className="space-y-2 text-left bg-card p-4 rounded-lg border border-border">
                              <p className="font-bold text-lg">{scanResult.student.name}</p>
                              <p className="text-sm text-muted-foreground">{scanResult.student.studentId.replace(/^STU-/, '')}</p>
                              <p className="text-sm text-muted-foreground">{scanResult.student.department}</p>
                              <p className="text-sm text-muted-foreground">{scanResult.student.program}</p>
                              {scanResult.timestamp && (
                                <div className="pt-2 mt-2 border-t border-border">
                                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                                    <Calendar className="h-3 w-3" />
                                    <span>{scanResult.timestamp}</span>
                                  </div>
                                </div>
                              )}
                            </div>
                          )}
                        </>
                      ) : (
                        <>
                          <XCircle className="h-20 w-20 text-destructive mx-auto" />
                          <Badge variant="destructive" className="text-lg px-4 py-2">
                            {scanResult.message}
                          </Badge>
                        </>
                      )}
                      <p className="text-xs text-muted-foreground mt-4">
                        Scanner is still active...
                      </p>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <div className="p-6 bg-card space-y-4">
              {/* Auto-Detected Session Info */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <Label className="text-base font-semibold text-foreground">Current Session</Label>
                  {sessionStatus.isOpen && (
                    <Badge variant="outline" className="animate-pulse border-success text-success">
                      Auto-Detected
                    </Badge>
                  )}
                </div>

                <div className={`p-4 rounded-lg border-2 text-center transition-colors ${sessionStatus.isOpen
                  ? "bg-[#1a7a3e]/10 border-[#1a7a3e] text-[#1a7a3e]"
                  : "bg-muted/50 border-muted text-muted-foreground"
                  }`}>
                  {sessionStatus.isOpen ? (
                    <div className="space-y-2">
                      <div className="flex items-center justify-center gap-2 text-xl font-bold">
                        {sessionStatus.period === "morning" ? (
                          <Clock className="h-6 w-6" />
                        ) : (
                          <Clock className="h-6 w-6" />
                        )}
                        <span>
                          {sessionStatus.period === "morning" ? "Morning" : "Afternoon"}
                          {" "}
                          {sessionStatus.type === "time_in" ? "Time In" : "Time Out"}
                        </span>
                      </div>
                      <div className="flex items-center justify-center gap-2 text-sm font-medium">
                        {sessionStatus.type === "time_in" ? (
                          <LogIn className="h-4 w-4" />
                        ) : (
                          <LogOut className="h-4 w-4" />
                        )}
                        <span>Ready to Scan</span>
                      </div>
                    </div>
                  ) : (
                    <div className="py-2">
                      <div className="font-semibold text-lg">{sessionStatus.message}</div>
                      <p className="text-sm opacity-80 mt-1">
                        No active scanning window at this time.
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {scanning ? (
                <Button
                  onClick={stopScanning}
                  variant="destructive"
                  className="w-full text-lg py-6"
                >
                  Stop Scanning
                </Button>
              ) : (
                <Button
                  onClick={() => {
                    if (!selectedEvent) return;
                    if (!sessionStatus.isOpen) {
                      const proceed = window.confirm("The session is currently closed. Start scanning anyway?");
                      if (!proceed) return;
                    }
                    startScanning();
                  }}
                  className={`w-full text-lg py-6 ${!selectedEvent ? "opacity-50 cursor-not-allowed" : sessionStatus.isOpen ? "bg-gradient-scan hover:opacity-90 shadow-glow" : "bg-warning/10 text-warning-foreground"}`}
                  disabled={!selectedEvent}
                >
                  <Camera className="mr-2 h-5 w-5" />
                  {sessionStatus.isOpen ? "Start Scanning" : "Start Scanning (Closed)"}
                </Button>
              )}

              {!selectedEvent && !eventsLoading && (
                <p className="text-sm text-destructive text-center">
                  Please select an event above to start scanning.
                </p>
              )}
            </div>
          </CardContent>
        </Card>
      </motion.div>

      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.5, delay: 0.4 }}
        className="text-center text-sm text-muted-foreground"
      >
        <p>Scan student QR codes (format: QR-XXXX-XXXXX)</p>
      </motion.div>
    </div>
  );
};

export default Scanner;






