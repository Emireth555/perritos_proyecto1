// routes/perritos.js
//
// PARADIGMA: este archivo es mayormente IMPERATIVO (Express controla el flujo
// paso a paso: validar -> guardar -> responder). Las partes DECLARATIVAS están
// marcadas explícitamente: son las consultas SQL.

const express = require('express');
const router = express.Router();
const pool = require('../db');
const { upload, validarYGuardarImagen, RUTA_IMAGENES } = require('../middleware/upload');
const { exigir } = require('../rbac'); // Proyecto 3: le pregunta a Prolog
const path = require('path');
const fs = require('fs');

// Borra de forma segura el archivo físico de una foto ya guardada
// (por ejemplo, cuando resulta que el registro era un duplicado y
// no queríamos quedarnos con la imagen que se acababa de escribir).
function borrarFotoSiExiste(nombreArchivo) {
    if (!nombreArchivo) return;
    const ruta = path.join(RUTA_IMAGENES, nombreArchivo);
    if (fs.existsSync(ruta)) fs.unlinkSync(ruta);
}

// ---------------------------------------------------------------------------
// POST /api/perritos — crear un registro (IDEMPOTENTE)
// Proyecto 3: pide el permiso 'registrar'. exigir() va ANTES de multer,
// así que sin permiso la foto ni se lee ni se escribe a disco.
// ---------------------------------------------------------------------------
router.post('/', exigir('registrar'), upload.single('foto'), validarYGuardarImagen, async (req, res) => {
    const conn = await pool.getConnection();
    try {
        const {
            idempotency_key,
            nombre,
            raza_id,
            color_principal_id,
            colores_adicionales,
            latitud,
            longitud,
        } = req.body;

        if (!idempotency_key) {
            return res.status(400).json({ error: 'Falta la clave de idempotencia' });
        }
        if (!nombre || !nombre.trim()) {
            return res.status(400).json({ error: 'Falta el nombre' });
        }
        if (!color_principal_id) {
            return res.status(400).json({ error: 'Falta el color principal' });
        }
        if (!latitud || !longitud) {
            return res.status(400).json({ error: 'Falta la ubicación' });
        }

        let coloresExtra = [];
        if (colores_adicionales) {
            try {
                coloresExtra = JSON.parse(colores_adicionales);
            } catch {
                return res.status(400).json({ error: 'Colores adicionales mal formados' });
            }
        }
        if (coloresExtra.length > 2) {
            return res.status(400).json({ error: 'Máximo 2 colores adicionales' });
        }
        if (coloresExtra.includes(Number(color_principal_id))) {
            return res.status(400).json({ error: 'Un color no puede repetirse' });
        }
        if (new Set(coloresExtra).size !== coloresExtra.length) {
            return res.status(400).json({ error: 'No se puede repetir un color adicional' });
        }

        // --- Chequeo de idempotencia ---
        const [existentes] = await conn.query(
            'SELECT id FROM perritos WHERE idempotency_key = ?',
            [idempotency_key]
        );

        if (existentes.length > 0) {
            // Ya existe: la imagen que se acaba de validar y guardar en
            // este intento repetido ya no sirve de nada, la borramos.
            borrarFotoSiExiste(req.fotoArchivo);
            const perritoExistente = await obtenerPerritoCompleto(existentes[0].id);
            return res.status(200).json(perritoExistente);
        }

        if (!req.fotoArchivo) {
            return res.status(400).json({ error: 'Falta la foto' });
        }

        await conn.beginTransaction();

        const [resultado] = await conn.query(
            `INSERT INTO perritos
        (idempotency_key, nombre, foto_archivo, raza_id, color_principal_id, latitud, longitud, fecha_registro)
       VALUES (?, ?, ?, ?, ?, ?, ?, NOW())`,
            [idempotency_key, nombre.trim(), req.fotoArchivo, raza_id || null, color_principal_id, latitud, longitud]
        );

        const perritoId = resultado.insertId;

        if (coloresExtra.length > 0) {
            const valores = coloresExtra.map((colorId) => [perritoId, colorId]);
            await conn.query('INSERT INTO perrito_colores (perrito_id, color_id) VALUES ?', [valores]);
        }

        await conn.commit();

        const perritoCreado = await obtenerPerritoCompleto(perritoId);
        return res.status(201).json(perritoCreado);
    } catch (err) {
        await conn.rollback();
        borrarFotoSiExiste(req.fotoArchivo);
        console.error(err);
        return res.status(500).json({ error: 'No se pudo registrar el perrito' });
    } finally {
        conn.release();
    }
});

// GET /api/perritos — lista (DECLARATIVO: JOIN resuelto por MySQL)
router.get('/', async (req, res) => {
    try {
        const [filas] = await pool.query(`
      SELECT p.id, p.nombre, p.foto_archivo, p.latitud, p.longitud, p.fecha_registro,
             r.nombre AS raza, c.nombre AS color_principal
      FROM perritos p
      LEFT JOIN razas r ON r.id = p.raza_id
      JOIN colores c ON c.id = p.color_principal_id
      ORDER BY p.fecha_registro DESC
    `);
        res.json(filas);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'No se pudo obtener la lista de perritos' });
    }
});

// GET /api/perritos/estadisticas/por-color — AGREGACIÓN declarativa
// OJO: esta ruta debe declararse ANTES que '/:id', porque de lo
// contrario Express podría intentar hacer coincidir el primer
// segmento con :id primero, dependiendo del orden de declaración.
router.get('/estadisticas/por-color', async (req, res) => {
    try {
        const [filas] = await pool.query(`
      SELECT c.nombre AS color, COUNT(*) AS total
      FROM perritos p
      JOIN colores c ON c.id = p.color_principal_id
      GROUP BY c.nombre
      ORDER BY total DESC
    `);
        res.json(filas);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'No se pudo calcular la estadística' });
    }
});

// GET /api/perritos/:id — detalle
router.get('/:id', async (req, res) => {
    try {
        const perrito = await obtenerPerritoCompleto(req.params.id);
        if (!perrito) return res.status(404).json({ error: 'Perrito no encontrado' });
        res.json(perrito);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'No se pudo obtener el registro' });
    }
});

// ---------------------------------------------------------------------------
// DELETE /api/perritos/:id — borrar un registro (Proyecto 3)
// Pide el permiso 'borrar'. Sus colores extra se borran solos
// (perrito_colores tiene ON DELETE CASCADE) y también se borra su foto.
// ---------------------------------------------------------------------------
router.delete('/:id', exigir('borrar'), async (req, res) => {
    try {
        const [[perrito]] = await pool.query('SELECT foto_archivo FROM perritos WHERE id = ?', [req.params.id]);
        if (!perrito) return res.status(404).json({ error: 'Perrito no encontrado' });

        await pool.query('DELETE FROM perritos WHERE id = ?', [req.params.id]);

        // Los datos de muestra comparten fotos: solo se borra si ya nadie la usa.
        const [[{ usos }]] = await pool.query(
            'SELECT COUNT(*) AS usos FROM perritos WHERE foto_archivo = ?',
            [perrito.foto_archivo]
        );
        if (Number(usos) === 0) borrarFotoSiExiste(perrito.foto_archivo);

        res.json({ borrado: Number(req.params.id) });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'No se pudo borrar el perrito' });
    }
});

async function obtenerPerritoCompleto(id) {
    const [[perrito]] = await pool.query(
        `
    SELECT p.id, p.nombre, p.foto_archivo, p.latitud, p.longitud, p.fecha_registro,
           r.nombre AS raza, c.nombre AS color_principal
    FROM perritos p
    LEFT JOIN razas r ON r.id = p.raza_id
    JOIN colores c ON c.id = p.color_principal_id
    WHERE p.id = ?
  `,
        [id]
    );

    if (!perrito) return null;

    const [coloresExtra] = await pool.query(
        `
    SELECT c.nombre
    FROM perrito_colores pc
    JOIN colores c ON c.id = pc.color_id
    WHERE pc.perrito_id = ?
  `,
        [id]
    );

    return { ...perrito, colores_adicionales: coloresExtra.map((c) => c.nombre) };
}

module.exports = router;