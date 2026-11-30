import type { RouteInfo } from "./domain";

export type TripCandidate = {
  allocationId: string;
  requestId: string;
  hospitalId: string;
  hospitalName: string;
  city: string;
  deliveryAddress?: string | null;
  latitude: number;
  longitude: number;
  priority: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  deadline: string | null;
  bagIds: string[];
};

export type TripInput = {
  allocationIds: string[];
  vehicleId: string;
  driverId: string;
  departure: string;
  serviceMinutes: number;
  returnToCenter: boolean;
};

export type TripStop = Pick<TripCandidate, "hospitalId" | "hospitalName" | "city" | "deliveryAddress" | "latitude" | "longitude"> & {
  arrival: string;
  delivery: string;
  cargo: TripCandidate[];
};

export type TripPlan = {
  feasible: boolean;
  stops: TripStop[];
  conflicts: { requestId: string; deadline: string; estimatedDelivery: string }[];
  durationSeconds: number;
  distanceKm: number;
  geometry: NonNullable<RouteInfo["geometry"]>;
  returnAt: string | null;
  version: string;
};

export type Trip = {
  id: string;
  driverId: string;
  vehicleId: string;
  startedAt: string;
  status: "IN_TRANSIT" | "RETURNING" | "COMPLETED";
  plan: TripPlan;
  stopStatuses: { position: number; deliveredAt: string | null }[];
  centerName: string;
  centerLatitude: number;
  centerLongitude: number;
};

export const tripStatus = {
  IN_TRANSIT: "Em trânsito",
  RETURNING: "Retorno ao hemocentro",
  COMPLETED: "Concluída",
};
