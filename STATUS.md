# Estado e próximos passos

Última atualização: 2026-12-22. Ler primeiro ao retomar; atualizar no fim de cada
sessão.

## POR FAZER no PC onde corre o painel (uma vez)

O histórico deste repositório foi reescrito a 2026-12-22. Uma cópia feita antes
disso ainda tem o histórico antigo. **Não fazer push, `git pull` nem merge a
partir dela** antes destes passos: o histórico antigo voltaria ao GitHub.

Assistente: faz isto quando o dono te abrir nesse PC, e explica-lhe o resultado.

1. Ver se a cópia é antiga:
   `git merge-base --is-ancestor bb25419 HEAD`
   - Termina sem erro (código 0): é antiga, continuar.
   - Dá erro: já está atualizada; saltar para o passo 6.
2. Ver se há trabalho que só existe nesse PC:
   `git status`, `git stash list`, `git branch -vv` e `git log --oneline bb25419..HEAD`.
3. Se houver alguma coisa, **parar, mostrar ao dono e guardar antes de
   continuar**: copiar os ficheiros alterados para uma pasta fora do repositório
   e guardar os commits com `git format-patch bb25419 -o <pasta fora do repositório>`.
4. Atualizar:
   `git fetch origin --prune --tags --force`
   `git switch master`
   `git reset --hard origin/master`
   Não usar `git clean`: o `.env` e os dados do painel não estão no git e têm de
   ficar onde estão.
5. Repor o que foi guardado no passo 3 (`git am` para os patches), rever e só
   então fazer commit e push.
6. Configurar o email noreply do GitHub do dono nesta cópia
   (`git config user.email`), confirmar que o painel arranca, e apagar esta
   secção do `STATUS.md` com commit e push.

## Onde estamos

- Última versão: 1.2.1 (relatório do MatchZy, guardar a demo ao apagar uma
  partida).

## Por decidir com o dono

- Substituir os zips das 11 releases, que ainda têm o `README.md` antigo.
- Passar as definições da app Android que são próprias da máquina
  (`mobile-app/twa-manifest.json` e ficheiros gerados) para configuração local
  fora do git.
