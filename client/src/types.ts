export type UserRole = "CLIENT" | "COURIER" | "ADMIN";

export type OrderStatus =
  | "CREATED"
  | "ASSIGNED"
  | "IN_TRANSIT"
  | "DELIVERED"
  | "CANCELLED";

export type HistoryStatus = OrderStatus | "REASSIGNED";

export interface User {
  id: number;
  email: string;
  full_name: string;
  phone: string;
  role: UserRole;
  is_active: boolean;
  notify_sms: boolean;
  notify_email: boolean;
  pdn_consent_at: string | null;
  pdn_consent_version: string;
  created_at: string;
}

export interface Tariff {
  id: number;
  name: string;
  base_price: string;
  price_per_km: string;
  price_per_kg: string;
  is_active: boolean;
  valid_from: string;
  total_cost?: string;
}

export interface PaymentInfo {
  id: number;
  order_id: number;
  provider: string;
  external_id: string;
  amount: string;
  status: string;
  paid_at: string | null;
  created_at: string;
}

export interface ReviewInfo {
  id: number;
  order_id: number;
  track_number: string;
  rating: number;
  comment: string;
  created_at: string;
}

export interface StatusHistoryItem {
  id: number;
  status: HistoryStatus;
  comment: string;
  changed_by_role?: string | null;
  created_at: string;
}

export interface Order {
  id: number;
  track_number: string;
  status: OrderStatus;
  weight_kg: string;
  distance_km: string;
  total_cost: string;
  tariff_id: number;
  tariff_name: string;
  pickup_address: string;
  delivery_address: string;
  pickup_coords: [number, number] | null;
  delivery_coords: [number, number] | null;
  parcel_description: string;
  delivery_photo: string | null;
  courier_id: number | null;
  courier_name: string | null;
  client_id: number | null;
  is_paid: boolean;
  has_review: boolean;
  desired_delivery_at: string | null;
  created_at: string;
  sender_contact?: string;
  recipient_contact?: string;
  payments?: PaymentInfo[];
  review?: ReviewInfo | null;
}

export interface RouteCalculation {
  distance_km: string;
  eta_minutes: number;
  weight_kg: string;
  pickup_coords: [number, number];
  delivery_coords: [number, number];
  route_geometry: [number, number][];
  route_source: "osrm" | "fallback";
  tariff: Tariff;
  total_cost: string;
  tariff_quotes: Tariff[];
}

export interface TrackingData {
  track_number: string;
  status: OrderStatus;
  tariff_name: string;
  distance_km: string;
  weight_kg: string;
  total_cost: string;
  parcel_description: string;
  pickup_address: string;
  delivery_address: string;
  pickup_coords: [number, number];
  delivery_coords: [number, number];
  route_geometry: [number, number][];
  eta_minutes: number;
  courier_coords: [number, number] | null;
  courier_name: string | null;
  courier_vehicle: string | null;
  delivery_photo: string | null;
  created_at: string;
  desired_delivery_at: string | null;
  history: StatusHistoryItem[];
}

export interface AddressSuggestion {
  label: string;
  lat: number;
  lng: number;
  source: string;
}

export interface NotificationItem {
  id: number;
  track_number: string;
  channel: string;
  recipient: string;
  status: string;
  sent_at: string;
}

export interface CourierProfile {
  rating: string;
  is_available: boolean;
  completed_orders: number;
  vehicle_type: string;
  current_lat: number | null;
  current_lng: number | null;
}

export interface AdminStats {
  total_orders: number;
  total_users: number;
  revenue: string;
  avg_rating: number;
  by_status: Record<string, number>;
  orders_by_day: { date: string; count: number }[];
  revenue_by_day: { date: string; amount: number }[];
  couriers: {
    user_id: number;
    full_name: string;
    email: string;
    is_available: boolean;
    vehicle_type: string;
    rating: string;
    completed_orders: number;
    active_orders: number;
  }[];
}

export interface AuditEvent {
  id: number;
  actor_email: string;
  action: string;
  entity_type: string;
  entity_id: number | null;
  created_at: string;
}
