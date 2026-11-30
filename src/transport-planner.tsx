import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { dateTime, localInput, short, type Vehicle } from "./domain";
import { RouteView } from "./pages";
import type { Trip, TripCandidate, TripInput, TripPlan } from "./trips";
import { Failure, QueryState, Title, useAction, useQuery, useSession } from "./ui";

const priorities = { LOW: "Baixa", MEDIUM: "Média", HIGH: "Alta", CRITICAL: "Crítica" };

export function TransportPlanner() {
  const { call, reloadOrders } = useSession();
  const candidates = useQuery<TripCandidate[]>("/trips/planning/candidates");
  const vehicles = useQuery<Vehicle[]>("/vehicles");
  const [vehicleId, setVehicle] = useState("");
  const [driverId, setDriver] = useState("");
  const drivers = useQuery<{ id: string; name: string }[]>(
    vehicleId ? `/trips/planning/drivers?vehicleId=${encodeURIComponent(vehicleId)}` : null,
  );
  const [selected, setSelected] = useState<string[]>([]);
  const [departure, setDeparture] = useState(() => localInput(new Date()));
  const [preview, setPreview] = useState<{ input: TripInput; plan: TripPlan }>();
  const [started, setStarted] = useState<Trip>();
  const action = useAction();

  const groups = new Map<string, TripCandidate[]>();
  for (const item of candidates.data ?? []) {
    const group = groups.get(item.hospitalId);
    if (group) group.push(item);
    else groups.set(item.hospitalId, [item]);
  }
  const selection = new Set(selected);
  const bagCount = (candidates.data ?? []).filter((item) => selection.has(item.allocationId))
    .reduce((total, item) => total + item.bagIds.length, 0);
  const invalidate = () => {
    setPreview(undefined);
    setStarted(undefined);
    action.clear();
  };

  function toggle(items: TripCandidate[], checked: boolean) {
    const next = new Set(selected);
    for (const item of items) {
      if (checked) next.add(item.allocationId);
      else next.delete(item.allocationId);
    }
    setSelected([...next]);
    invalidate();
  }

  function calculate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const input: TripInput = {
      allocationIds: selected,
      vehicleId,
      driverId,
      departure: new Date(departure).toISOString(),
      serviceMinutes: Number(form.get("serviceMinutes")),
      returnToCenter: form.get("returnToCenter") === "on",
    };
    invalidate();
    void action.run(async () => {
      setPreview({ input, plan: await call<TripPlan>("/trips/planning/preview", "POST", input) });
    });
  }

  function start() {
    if (!preview?.plan.feasible) return;
    void action.run(async () => {
      const trip = await call<Trip>("/trips", "POST", { plan: preview.input, version: preview.plan.version });
      setPreview(undefined);
      setSelected([]);
      setStarted(trip);
      candidates.reload();
      reloadOrders();
    });
  }

  return (
    <>
      <Title section="LOGÍSTICA" title="Planejar viagem" text="Selecione as requisições que vão sair no mesmo veículo." />
      <Link className="secondary" to="/logistica/trajeto">Consultar trajeto para um hospital</Link>
      {started && <p role="status" className="card padded space-top">Viagem iniciada. <Link to={`/viagens/${started.id}`}>Abrir roteiro</Link></p>}
      <div className="form-layout space-top">
        <form className="card form-card" onSubmit={calculate}>
          <fieldset className="trip-fields" disabled={action.busy}>
            <legend>Requisições prontas para envio</legend>
            {!candidates.data && <QueryState query={candidates} />}
            {candidates.data?.length === 0 && <p>Nenhuma requisição pronta para expedir.</p>}
            {Array.from(groups.values(), (items) => (
              <fieldset className="trip-hospital" key={items[0].hospitalId}>
                <legend>{items[0].hospitalName} · {items[0].city}</legend>
                <label className="trip-choice">
                  <input type="checkbox" checked={items.every((item) => selection.has(item.allocationId))}
                    onChange={(event) => toggle(items, event.target.checked)} />
                  Selecionar todo o hospital
                </label>
                {items.map((item) => <label className="trip-choice" key={item.allocationId}>
                  <input type="checkbox" checked={selection.has(item.allocationId)}
                    onChange={(event) => toggle([item], event.target.checked)} />
                  <span>Requisição {short(item.requestId)} · {priorities[item.priority]} · {item.bagIds.length} bolsa(s)
                    <small>{item.deadline ? `Prazo ${dateTime(item.deadline)}` : "Sem prazo registrado"}</small>
                  </span>
                </label>)}
              </fieldset>
            ))}
            {selected.length > 0 && <p role="status">{selected.length} requisição(ões) · {bagCount} bolsa(s)</p>}
            <label>Veículo
              <select required value={vehicleId} onChange={(event) => {
                setVehicle(event.target.value);
                setDriver("");
                invalidate();
              }}>
                <option value="">Selecione</option>
                {vehicles.data?.map((vehicle) => <option key={vehicle.id} value={vehicle.id}>{vehicle.code} · {vehicle.capacity} bolsas</option>)}
              </select>
            </label>
            {!vehicles.data && <QueryState query={vehicles} />}
            <label>Motorista
              <select required value={driverId} disabled={!vehicleId} onChange={(event) => { setDriver(event.target.value); invalidate(); }}>
                <option value="">Selecione</option>
                {drivers.data?.map((driver) => <option key={driver.id} value={driver.id}>{driver.name}</option>)}
              </select>
            </label>
            {vehicleId && !drivers.data && <QueryState query={drivers} />}
            {vehicleId && drivers.data?.length === 0 && <p>Este veículo não tem um motorista ativo vinculado.</p>}
            <label>Horário de saída
              <input type="datetime-local" required value={departure} onChange={(event) => { setDeparture(event.target.value); invalidate(); }} />
            </label>
            <label>Minutos de atendimento por parada
              <input type="number" min="1" max="120" name="serviceMinutes" defaultValue="10" required onChange={invalidate} />
            </label>
            <label className="trip-choice"><input type="checkbox" name="returnToCenter" onChange={invalidate} /> Incluir retorno ao hemocentro</label>
            <button className="primary" disabled={selected.length === 0 || !driverId}>Calcular roteiro</button>
          </fieldset>
          <Failure error={action.error} />
          {action.busy && <p role="status">Processando roteiro…</p>}
        </form>
        {preview && <section className="card summary-card" aria-label="Prévia do roteiro">
          <h2>Prévia do roteiro</h2>
          {!preview.plan.feasible && <p role="alert" className="warning">O roteiro ultrapassa prazos. Ajuste a seleção e calcule novamente.</p>}
          <RouteView route={{ distanceKm: preview.plan.distanceKm, estimatedDurationSeconds: preview.plan.durationSeconds, geometry: preview.plan.geometry }} />
          <ol className="trip-stops">
            {preview.plan.stops.map((stop) => <li key={stop.hospitalId}>
              <strong>{stop.hospitalName}</strong>
              <p>Chegada {dateTime(stop.arrival)} · entrega {dateTime(stop.delivery)}</p>
              {stop.cargo.map((item) => <div key={item.allocationId}>
                Requisição {short(item.requestId)} · {item.bagIds.length} bolsa(s)
                {preview.plan.conflicts.some((conflict) => conflict.requestId === item.requestId) &&
                  <p className="warning">Prazo {dateTime(item.deadline!)} · previsão {dateTime(stop.delivery)}</p>}
              </div>)}
            </li>)}
          </ol>
          {preview.plan.returnAt && <p>Retorno previsto {dateTime(preview.plan.returnAt)}</p>}
          <button className="primary" type="button" disabled={action.busy || !preview.plan.feasible} onClick={start}>Confirmar saída</button>
        </section>}
      </div>
    </>
  );
}
