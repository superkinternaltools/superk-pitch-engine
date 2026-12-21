// Public values: safe to ship to browsers (the publishable key only reaches the API function and realtime).
export const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || "https://ypazguwvfrbypmjitybj.supabase.co";
export const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_KEY || "sb_publishable_Keo98UtP1jqoFy6xn-zzEQ_y5-mRr8A";
export const API_URL = SUPABASE_URL + "/functions/v1/api";
