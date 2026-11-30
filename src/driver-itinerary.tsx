import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { dateTime } from "./domain";
import { type Trip, tripStatus } from "./trips";
import { Failure, QueryState, Title, useAction, useQuery, useSession } from "./ui";

export function TripHistory({ driver = false }: { driver?: boolean }) {
  const trips = useQuery<Trip[]>("/trips");

  return <>
    {driver ? <Title section="TRANSPORTE" title="Minhas viagens" /> : <h2>Viagens com roteiro</h2>}
    {!trips.data && <QueryState query={trips} />}
    {trips.data?.length === 0 && <p>Nenhuma viagem registrada.</p>}
    <div className="trip-history">
      {trips.data?.map((trip) => <article className="card padded" key={trip.id}>
        <strong>{tripStatus[trip.status]}</strong>
        <p>{dateTime(trip.startedAt)} · {trip.plan.stops.length} parada(s)</p>
        <Link to={`/viagens/${trip.id}`}>Abrir roteiro</Link>
      </article>)}
    </div>
  </>;
}

function directions(latitude: number, longitude: number) {
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${latitude},${longitude}`)}`;
}

export function DriverItinerary() {
  const { id } = useParams();
  const { call, user } = useSession();
  const query = useQuery<Trip>(id ? `/trips/${id}` : null);
  const [confirmed, setConfirmed] = useState<Trip>();
  const action = useAction();
  const trip = confirmed?.id === id ? confirmed : query.data;
  const next = trip?.stopStatuses.find((stop) => !stop.deliveredAt)?.position;
  const canConfirm = user.role === "TRANSPORTADOR";

  function confirm(path: string) {
    void action.run(async () => setConfirmed(await call<Trip>(path, "POST")));
  }

  return <>
    <Title section="TRANSPORTE" title="Roteiro da viagem" />
    <Link className="secondary" to="/rastreio">Voltar para viagens</Link>
    {!trip && <QueryState query={query} />}
    {trip && <>
      <p role="status">{tripStatus[trip.status]}</p>
      <ol className="trip-stops">
        {trip.plan.stops.map((stop, index) => {
          const position = index + 1;
          const deliveredAt = trip.stopStatuses[index]?.deliveredAt;
          return <li className="card padded" key={stop.hospitalId}>
            {next === position && <p className="muted">Próxima parada</p>}
            <h2>{stop.hospitalName}</h2>
            <p>{stop.deliveryAddress ?? `${stop.latitude.toFixed(5)}, ${stop.longitude.toFixed(5)}`} · {stop.city}</p>
            <p>{deliveredAt ? `Entregue em ${dateTime(deliveredAt)}` : `Chegada prevista ${dateTime(stop.arrival)}`}</p>
            {!deliveredAt && <a className="secondary" target="_blank" rel="noreferrer" href={directions(stop.latitude, stop.longitude)}>Abrir navegação</a>}
            <details open={next === position || undefined}>
              <summary>Bolsas desta parada</summary>
              <ul className="trip-manifest">
                {stop.cargo.flatMap((item) => item.bagIds).map((bagId) => <li key={bagId}>{bagId}</li>)}
              </ul>
            </details>
            {canConfirm && next === position && <button className="primary" disabled={action.busy}
              onClick={() => confirm(`/trips/${trip.id}/stops/${position}/complete`)}>Confirmar entrega</button>}
          </li>;
        })}
      </ol>
      {trip.status === "RETURNING" && <section className="card padded">
        <h2>Retorno ao hemocentro</h2>
        <p>{trip.centerName} · {trip.plan.returnAt && dateTime(trip.plan.returnAt)}</p>
        <div className="trip-actions">
          <a className="secondary" target="_blank" rel="noreferrer"
            href={directions(trip.centerLatitude, trip.centerLongitude)}>Navegar para o hemocentro</a>
          {canConfirm && <button className="primary" disabled={action.busy}
            onClick={() => confirm(`/trips/${trip.id}/return`)}>Confirmar chegada ao hemocentro</button>}
        </div>
      </section>}
      <Failure error={action.error} />
    </>}
  </>;
}
