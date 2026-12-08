// backend/rbac.js — Proyecto 3, integración 2: el backend le pregunta a Prolog.
//
// Aquí NO hay ninguna regla de roles. El backend solo dice QUÉ PERMISO
// necesita cada servicio ('registrar', 'borrar', ...); QUIÉN lo tiene lo
// decide el RBAC de Prolog (logico/rbac.pl), que contesta por HTTP.

// Dentro de Docker: http://logico:8000 (lo pone docker-compose.yml).
const RBAC = process.env.RBAC_URL || 'http://localhost:8000';

// Si Prolog no contesta en este tiempo, se considera apagado.
const ESPERA_MS = 2000;

// Le pregunta a Prolog si el usuario tiene el permiso.
// Regresa el código que contestó: 200 permitido, 403 prohibido, 401 no identificado.
// Si Prolog no responde, regresa 503: sin Prolog, nadie pasa.
async function preguntar(usuario, permiso) {
    const url = `${RBAC}/rbac/puede?usuario=${encodeURIComponent(usuario)}&permiso=${encodeURIComponent(permiso)}`;
    try {
        const respuesta = await fetch(url, { signal: AbortSignal.timeout(ESPERA_MS) });
        return respuesta.status;
    } catch {
        return 503;
    }
}

// Mensaje para cada código con el que se bloquea una petición.
const MENSAJES = {
    401: 'Escoge un usuario',
    403: 'No tienes permiso para hacer esto',
    503: 'El servicio de permisos no responde',
};

// Middleware de Express: antes de que el servicio trabaje, pregunta a Prolog.
// Uso:  router.delete('/:id', exigir('borrar'), async (req, res) => { ... })
// El usuario llega en el encabezado X-Usuario (lo manda la página).
function exigir(permiso) {
    return async (req, res, next) => {
        const usuario = req.get('X-Usuario') || '';
        const codigo = await preguntar(usuario, permiso);
        if (codigo === 200) return next();
        console.log(`RBAC: ${usuario || '(sin usuario)'} pidió "${permiso}" → ${codigo}`);
        return res.status(codigo).json({ error: MENSAJES[codigo] || 'Bloqueado' });
    };
}

module.exports = { preguntar, exigir };
