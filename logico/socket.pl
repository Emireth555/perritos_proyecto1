:- encoding(utf8).
% socket.pl — CÁSCARA: el RBAC contestando por un socket TCP, en el puerto 5000.
%
% Protocolo: el cliente manda una meta de Prolog terminada en punto, con el
% resultado en una variable llamada R. El servidor contesta UNA línea de JSON:
%
%   {"ok":true,  "respuesta": ...}     la meta se demostró; respuesta es el valor de R
%   {"ok":false, "error": "..."}       no permitida, sin solución, error o tiempo agotado
%
% Uso:  swipl socket.pl
:- use_module(library(socket)).
:- use_module(library(http/json)).
:- use_module(library(time)).
:- consult(rbac).
:- initialization(main, main).

% ---- la lista blanca: las únicas metas que se aceptan desde la red ----
permitida(salud(_)).
permitida(decision(_, _, _)).

salud(ok).

puerto(5000).
segundos_por_meta(2).

main :-
    puerto(Puerto),
    tcp_socket(S),
    tcp_setopt(S, reuseaddr),
    tcp_bind(S, Puerto),
    tcp_listen(S, 5),
    tcp_open_socket(S, Escucha, _),
    format("Prolog escuchando en el puerto ~d~n", [Puerto]),
    aceptar(Escucha).

% Un cliente a la vez: mientras se atiende una conexión, las demás esperan en fila.
aceptar(Escucha) :-
    tcp_accept(Escucha, Socket, _Cliente),
    catch(atender(Socket), Error, print_message(error, Error)),
    aceptar(Escucha).

atender(Socket) :-
    tcp_open_socket(Socket, Par),
    stream_pair(Par, Entrada, Salida),
    set_stream(Entrada, encoding(utf8)),
    set_stream(Salida, encoding(utf8)),
    call_cleanup(responder(Entrada, Salida), close(Par, [force(true)])).

% Lee una meta, la resuelve, contesta, y repite hasta que el cliente cierra.
responder(Entrada, Salida) :-
    catch(read_term(Entrada, Meta, [variable_names(Vars)]),
          _ErrorDeSintaxis,
          Meta = '$ilegible'),
    (   Meta == end_of_file
    ->  true
    ;   resolver(Meta, Vars, Respuesta),
        json_write(Salida, Respuesta, [width(0)]),
        nl(Salida),
        flush_output(Salida),
        responder(Entrada, Salida)
    ).

% resolver(+Meta, +Vars, -Respuesta): Respuesta es el término JSON que se manda.
resolver(Meta, _, Respuesta) :-
    \+ permitida(Meta), !,
    fallo('meta no permitida', Respuesta).
resolver(Meta, Vars, Respuesta) :-
    segundos_por_meta(Segundos),
    (   catch(call_with_time_limit(Segundos, once(Meta)), Error, true)
    ->  (   var(Error)
        ->  valor_de_r(Vars, R),
            Respuesta = json([ok = @(true), respuesta = R])
        ;   Error == time_limit_exceeded
        ->  fallo('tiempo agotado', Respuesta)
        ;   print_message(error, Error),
            fallo('error al resolver la meta', Respuesta)
        )
    ;   fallo('sin solución', Respuesta)
    ).

fallo(Mensaje, json([ok = @(false), error = Mensaje])).

% El valor con el que quedó la variable R de la meta (null si no había R).
valor_de_r(Vars, R) :- memberchk('R' = R, Vars), nonvar(R), !.
valor_de_r(_, @(null)).
