import { expect, test } from "@playwright/test";

test.use({
  launchOptions: { executablePath: "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe" },
  viewport: { width: 1280, height: 900 },
});

test("requisições separam entregues e permitem filtrar e ordenar por prioridade", async ({ page }) => {
  const order = {
    id: "a0000000-0000-4000-8000-000000000001",
    status: "ALLOCATED",
    hospitalName: "Hospital Norte",
    priority: "LOW",
    component: "RED_BLOOD_CELLS",
    bloodType: "O",
    rhFactor: "POSITIVE",
    quantity: 1,
  };
  const requests = [
    order,
    { ...order, id: "b0000000-0000-4000-8000-000000000002", status: "PENDING", hospitalName: "Hospital Sul", priority: "CRITICAL" },
    { ...order, id: "c0000000-0000-4000-8000-000000000003", hospitalName: "Hospital Central", priority: "HIGH" },
    { ...order, id: "d0000000-0000-4000-8000-000000000004", status: "DELIVERED", hospitalName: "Hospital Oeste", priority: "HIGH" },
  ];
  const paths: string[] = [];
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname.replace("/api/v1", "");
    paths.push(path);
    if (path === "/auth/me") return route.fulfill({ json: { id: "center-operator", name: "Operador", role: "HEMOCENTRO" } });
    if (path === "/requests") return route.fulfill({ json: { content: requests, totalPages: 1 } });
    if (path === `/requests/${order.id}`) {
      return route.fulfill({
        json: { request: order, allocations: [{ id: "a1", status: "ALLOCATED", createdAt: "2026-11-30T12:00:00Z", bags: [], route: null, transportId: null }] },
      });
    }
    return route.fulfill({ json: { content: [], totalPages: 0 } });
  });

  await page.goto("http://127.0.0.1:5179/pedidos");
  const hospitals = page.locator('tbody td[data-label="Hospital solicitante"]');
  const priorityHeader = page.getByRole("columnheader").filter({ hasText: "Prioridade" });
  await expect(hospitals).toHaveText(["Hospital Sul", "Hospital Central", "Hospital Norte"]);
  await expect(priorityHeader).toHaveAttribute("aria-sort", "descending");
  await page.getByRole("button", { name: "Ordenar por prioridade" }).click();
  await expect(priorityHeader).toHaveAttribute("aria-sort", "ascending");
  await expect(hospitals).toHaveText(["Hospital Norte", "Hospital Central", "Hospital Sul"]);

  await page.getByLabel("Filtrar por prioridade").selectOption("HIGH");
  await expect(hospitals).toHaveText(["Hospital Central"]);
  await page.getByLabel("Filtrar por situação").selectOption("PENDING");
  await expect(page.getByText("Nenhum registro encontrado.")).toBeVisible();
  await expect(page.getByRole("option", { name: "Entregue", exact: true })).toHaveCount(0);
  const currentTab = page.getByRole("tab", { name: "Requisições" });
  await currentTab.focus();
  await currentTab.press("ArrowRight");
  const deliveredTab = page.getByRole("tab", { name: "Entregues" });
  await expect(deliveredTab).toBeFocused();
  await expect(deliveredTab).toHaveAttribute("aria-selected", "true");
  await expect(hospitals).toHaveText(["Hospital Oeste"]);
  await expect(page.getByLabel("Filtrar por situação")).toHaveCount(0);
  await page.getByLabel("Filtrar por prioridade").selectOption("LOW");
  await expect(page.getByText("Nenhuma requisição entregue encontrada.")).toBeVisible();
  await currentTab.click();
  await expect(page.getByLabel("Filtrar por situação")).toHaveValue("PENDING");
  await page.getByLabel("Filtrar por situação").selectOption("");
  await page.getByLabel("Filtrar por prioridade").selectOption("");

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Prioridade mais baixa primeiro" }).click();
  await expect(hospitals).toHaveText(["Hospital Sul", "Hospital Central", "Hospital Norte"]);
  await page.getByRole("link", { name: "Abrir requisição A0000000" }).click();
  await expect(page.getByRole("heading", { name: "Requisição #A0000000" })).toBeVisible();
  await expect(page.getByText("Alocado").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Iniciar transporte" })).toHaveCount(0);
  expect(paths).not.toContain("/vehicles");
  expect(paths).not.toContain("/transports/start");
});
