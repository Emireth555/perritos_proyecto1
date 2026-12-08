:- encoding(utf8).
% rbac.pl — NÚCLEO: quién puede hacer qué en la app de perritos.
% Es el RBAC del Ejercicio 12 con los datos de esta app.
% Solo hechos y reglas: no usa la red, no lee archivos y no modifica nada.

% ---- los niveles: hereda(R, S) dice que el rol R está justo arriba del rol S ----
hereda(usuario, visitante).
hereda(moderador, usuario).
hereda(admin, moderador).

% ---- el permiso que se le asignó directamente a cada rol ----
directo(visitante, ver).
directo(usuario, registrar).
directo(moderador, editar).
directo(admin, borrar).

% ---- los usuarios de ejemplo: uno con cada rol ----
usuario(pedro).
usuario(luis).
usuario(ana).
usuario(dora).

rol(pedro, visitante).
rol(luis, usuario).
rol(ana, moderador).
rol(dora, admin).

% ---- las reglas del Ejercicio 12 ----

% Un rol tiene un permiso si se le asignó directamente...
tiene(R, P) :- directo(R, P).
% ...o si lo tiene el rol que está justo abajo (recursión: baja nivel por nivel).
tiene(R, P) :- hereda(R, S), tiene(S, P).

% Un usuario puede hacer algo si su rol tiene ese permiso.
puede(U, P) :- rol(U, R), tiene(R, P).

% ---- la decisión: lo que se le contesta a quien pregunta ----

% decision(+Usuario, +Permiso, -Decision) is det.
% Decision es permitido, prohibido o no_identificado.
decision(Usuario, Permiso, Decision) :-
    (   puede(Usuario, Permiso) -> Decision = permitido
    ;   usuario(Usuario)        -> Decision = prohibido
    ;   Decision = no_identificado
    ).
