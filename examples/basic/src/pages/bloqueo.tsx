import { Head } from "@calumet/suamox-head";
import { useBlocker } from "@calumet/suamox-router";
import { useState } from "react";

export default function BloqueoPage() {
  const [dirty, setDirty] = useState(false);
  const blocker = useBlocker(dirty);

  return (
    <div>
      <Head>
        <title>Suamox - Bloqueo</title>
      </Head>
      <h1>Bloqueo</h1>
      <label>
        <input type="checkbox" checked={dirty} onChange={(e) => setDirty(e.target.checked)} />
        Cambios sin guardar
      </label>
      <a href="/counter">Ir a Counter</a>
      <a href="/bloqueo?paso=2">Paso 2</a>
      <a href="#seccion">Seccion</a>
      {blocker.state === "blocked" && (
        <div role="dialog">
          <p>Salir a {blocker.to?.pathname}</p>
          <button type="button" onClick={blocker.reset}>
            Seguir editando
          </button>
          <button
            type="button"
            onClick={() => {
              setDirty(false);
              blocker.proceed();
            }}
          >
            Descartar
          </button>
        </div>
      )}
      <p id="seccion">Seccion</p>
    </div>
  );
}
