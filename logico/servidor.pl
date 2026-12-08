:- encoding(utf8).
% servidor.pl — lo que corre el contenedor logico:
% el RBAC por HTTP (puerto 8000) y por socket TCP (puerto 5000).
%
% Uso:  swipl servidor.pl
:- consult(web).                  % arranca el servidor HTTP, en hilos aparte
:- consult(socket).               % define main/0, que se queda atendiendo el socket
:- initialization(main, main).
