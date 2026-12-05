// Subconjunto curado dos convars do MatchZy (ver "find matchzy" no servidor
// para a lista completa) - só os que fazem sentido afinar aqui, sem duplicar
// o que o painel já tem a sério (pausas/timeouts já são geridos pelos
// convars nativos em convarRegistry.js, não pelo MatchZy).
//
// autostartMode é A decisão central: 0 (adormecido) é o que fica ativo por
// defeito ao ligar o plugin (ver mods.enableMatchzy) - nesse estado nada do
// resto desta lista tem efeito, porque o MatchZy não está a gerir partida
// nenhuma. Mudar para 1 (Modo de partida) é que liga de facto a ronda de
// faca automática, gravação de demo automática, etc.
const MATCHZY_CONVARS = [
  { key: 'matchzy_autostart_mode', label: 'Modo ao carregar o plugin', category: 'Modo', type: 'enum',
    enumValues: [
      { value: 0, label: 'Adormecido (recomendado) - plugin disponível mas não gere a partida' },
      { value: 1, label: 'Modo de partida - MatchZy assume ready-up, veto, ronda de faca, etc.' },
      { value: 2, label: 'Modo de prática' },
    ], default: 0, liveApplicable: true },
  { key: 'matchzy_knife_enabled_default', label: 'Ronda de faca automática antes da partida (só em Modo de partida)', category: 'Modo', type: 'bool', default: true, liveApplicable: true },
  { key: 'matchzy_demo_recording_enabled', label: 'Gravar demo automaticamente quando a partida fica "live" (só em Modo de partida)', category: 'Modo', type: 'bool', default: true, liveApplicable: true },
  { key: 'matchzy_minimum_ready_required', label: 'Nº mínimo de jogadores prontos para iniciar (0 = todos têm de dar .ready)', category: 'Modo', type: 'int', min: 0, max: 10, step: 1, default: 2, liveApplicable: true },

  { key: 'matchzy_everyone_is_admin', label: 'Todos os jogadores têm admin do MatchZy (.pause, .tech, etc.)', category: 'Administração', type: 'bool', default: false, liveApplicable: true },
  { key: 'matchzy_enable_tech_pause', label: 'Permitir pausa técnica (.tech)', category: 'Administração', type: 'bool', default: true, liveApplicable: true },
  { key: 'matchzy_max_tech_pauses', label: 'Nº de pausas técnicas por equipa, por mapa (0 = sem limite)', category: 'Administração', type: 'int', min: 0, max: 10, step: 1, default: 0, liveApplicable: true },
  { key: 'matchzy_kick_when_no_match_loaded', label: 'Expulsar todos se não houver partida MatchZy carregada', category: 'Administração', type: 'bool', default: false, liveApplicable: true },
  { key: 'matchzy_show_credits_on_match_start', label: 'Mostrar mensagem "MatchZy Plugin by WD-" no início da partida', category: 'Administração', type: 'bool', default: true, liveApplicable: true },
  { key: 'matchzy_enable_damage_report', label: 'Mostrar relatório de dano depois de cada ronda', category: 'Administração', type: 'bool', default: true, liveApplicable: true },
];

const BY_KEY = Object.fromEntries(MATCHZY_CONVARS.map((c) => [c.key, c]));

function get(key) {
  return BY_KEY[key];
}

module.exports = { MATCHZY_CONVARS, get };
