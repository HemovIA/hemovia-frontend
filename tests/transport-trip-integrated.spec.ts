import { expect, test } from "@playwright/test";
import type { Trip, TripCandidate, TripInput, TripPlan } from "../src/trips";

test.use({
  launchOptions: { executablePath: "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe" },
  viewport: { width: 390, height: 844 },
});

const origin = process.env.HEMOVIA_TRIP_FRONTEND_URL ?? "http://127.0.0.1:5179";
const driver = { id: "driver-1", name: "João Motorista", role: "TRANSPORTADOR", vehicleId: "v-1" };
const center = { id: "center-operator", name: "Operador", role: "HEMOCENTRO", bloodCenterId: "center-1" };

function request(allocationId: string, hospitalId: string, hospitalName: string): TripCandidate {
  return {
    allocationId, requestId: allocationId, hospitalId, hospitalName, city: "Recife", deliveryAddress: "Entrada de entregas", latitude: -8.05, longitude: -34.9,
    priority: "HIGH", deadline: "2030-01-01T12:00:00Z", bagIds: [`bolsa-${allocationId}`],
  };
}

const cargo = [
  request("alocacao-1", "hospital-a", "Hospital A"),
  request("alocacao-2", "hospital-a", "Hospital A"),
  request("alocacao-3", "hospital-b", "Hospital B"),
  request("alocacao-4", "hospital-b", "Hospital B"),
];

test("@spec:AC-144 @spec:AC-148 @spec:AC-149 seleção, conflito, retorno e saída da expedição", async ({ page, context }) => {
  await context.addCookies([{ name: "XSRF-TOKEN", value: "test", url: origin }]);
  let infeasible = true;
  let dispatched = false;
  let calculation: TripInput | undefined;
  await page.route("**/api/v1/**", async (interception) => {
    const path = new URL(interception.request().url()).pathname.replace("/api/v1", "");
    if (path === "/auth/me") return interception.fulfill({ json: center });
    if (path === "/trips/planning/candidates") return interception.fulfill({ json: dispatched ? [] : cargo });
    if (path === "/vehicles") return interception.fulfill({ json: [{ id: "v-1", code: "V-01", capacity: 10 }] });
    if (path === "/trips/planning/drivers") return interception.fulfill({ json: [driver] });
    if (path === "/trips/planning/preview") {
      calculation = interception.request().postDataJSON() as TripInput;
      const selected = cargo.filter((item) => calculation!.allocationIds.includes(item.allocationId));
      const body = newPlan(selected, !infeasible, calculation.returnToCenter);
      return interception.fulfill({ json: body });
    }
    if (path === "/trips" && interception.request().method() === "POST") {
      expect(interception.request().postDataJSON()).toEqual({ plan: calculation, version: "latest-plan" });
      dispatched = true;
      return interception.fulfill({ status: 201, json: trip(newPlan(cargo, true, true)) });
    }
    return interception.fulfill({ json: { content: [], totalPages: 0 } });
  });

  await page.goto(`${origin}/logistica`);
  await page.getByRole("group", { name: "Hospital A · Recife" }).getByLabel("Selecionar todo o hospital").check();
  await page.getByRole("group", { name: "Hospital B · Recife" }).getByRole("checkbox").nth(1).check();
  await page.getByLabel("Veículo").selectOption("v-1");
  await page.getByLabel("Motorista").selectOption(driver.id);
  await page.getByRole("button", { name: "Calcular roteiro" }).click();
  await expect(page.getByRole("alert")).toContainText("ultrapassa prazos");
  await expect(page.getByRole("button", { name: "Confirmar saída" })).toBeDisabled();
  expect(calculation?.allocationIds).toEqual(["alocacao-1", "alocacao-2", "alocacao-3"]);
  expect(calculation?.returnToCenter).toBe(false);
  infeasible = false;
  await page.getByLabel("Incluir retorno ao hemocentro").check();
  await page.getByRole("button", { name: "Calcular roteiro" }).click();
  await expect(page.getByText(/Retorno previsto/)).toBeVisible();
  await page.getByRole("button", { name: "Confirmar saída" }).click();
  await expect(page.getByText("Viagem iniciada.")).toBeVisible();
});

test("@spec:AC-153 @spec:AC-154 @spec:AC-155 @spec:AC-157 motorista vê a próxima parada e confirma o retorno", async ({ page, context }) => {
  await context.addCookies([{ name: "XSRF-TOKEN", value: "test", url: origin }]);
  const state = trip(newPlan([cargo[0], cargo[2]], true, true));
  await page.route("**/api/v1/**", async (interception) => {
    const path = new URL(interception.request().url()).pathname.replace("/api/v1", "");
    if (path === "/auth/me") return interception.fulfill({ json: driver });
    if (path === "/trips") return interception.fulfill({ json: [state] });
    if (path === "/trips/viagem-1/stops/1/complete") state.stopStatuses[0].deliveredAt = "2030-01-01T10:00:00Z";
    if (path === "/trips/viagem-1/stops/2/complete") {
      state.stopStatuses[1].deliveredAt = "2030-01-01T11:00:00Z";
      state.status = "RETURNING";
    }
    if (path === "/trips/viagem-1/return") state.status = "COMPLETED";
    return interception.fulfill({ json: state });
  });

  await page.goto(origin);
  await page.getByRole("link", { name: "Abrir roteiro" }).click();
  const first = page.getByRole("listitem").filter({ has: page.getByRole("heading", { name: "Hospital A" }) });
  await expect(first.getByText("Próxima parada")).toBeVisible();
  await expect(first.getByText("bolsa-alocacao-1")).toBeVisible();
  await expect(first.getByText(/Entrada de entregas/)).toBeVisible();
  await expect(first.getByRole("link", { name: "Abrir navegação" })).toHaveAttribute("href", /destination=/);
  await first.getByRole("button", { name: "Confirmar entrega" }).click();
  await expect(first.getByText(/Entregue em/)).toBeVisible();
  const second = page.getByRole("listitem").filter({ has: page.getByRole("heading", { name: "Hospital B" }) });
  await expect(second.getByText("Próxima parada")).toBeVisible();
  await second.getByRole("button", { name: "Confirmar entrega" }).click();
  await page.getByRole("button", { name: "Confirmar chegada ao hemocentro" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Concluída" })).toBeVisible();
});

function newPlan(items: TripCandidate[], feasible: boolean, back: boolean): TripPlan {
  const hospitals = [...new Set(items.map((item) => item.hospitalId))];
  return {
    stops: hospitals.map((id) => {
      const group = items.filter((item) => item.hospitalId === id);
      return { ...group[0], cargo: group, arrival: "2030-01-01T10:00:00Z", delivery: "2030-01-01T10:10:00Z" };
    }),
    feasible, conflicts: feasible ? [] : [{ requestId: items[0].requestId, deadline: items[0].deadline!, estimatedDelivery: "2030-01-01T14:00:00Z" }],
    geometry: { coordinates: [[-34.9, -8.05], [-34.88, -8.06]] }, durationSeconds: back ? 3000 : 2400,
    distanceKm: back ? 12 : 7, returnAt: back ? "2030-01-01T11:00:00Z" : null, version: "latest-plan",
  };
}

function trip(plan: TripPlan): Trip {
  return { id: "viagem-1", plan, driverId: driver.id, vehicleId: "v-1", status: "IN_TRANSIT",
    startedAt: "2030-01-01T09:50:00Z", centerName: "Hemocentro", centerLatitude: -8.04, centerLongitude: -34.89,
    stopStatuses: plan.stops.map((_, index) => ({ position: index + 1, deliveredAt: null })) };
}
