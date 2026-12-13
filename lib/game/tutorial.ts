export type TutorialAction = 'claim' | 'build_foundry' | 'production' | 'build_trade_hub' | 'contracts' | 'upgrade_hq';

export type TutorialStep = {
  key: string;
  title: string;
  description: string;
  actionTab: 'city' | 'build' | 'missions';
  action: TutorialAction;
  actionLabel: string;
  why: string;
  hint: string;
  targetBuilding?: 'foundry' | 'trade_hub' | 'hq';
  reward: { ore?: number; energy?: number; parts?: number; credits?: number; science?: number; crystals?: number; cosmeticId?: string };
};

export const TUTORIAL_STEPS: TutorialStep[] = [
  {
    key: 'welcome',
    title: 'Ресурсы для первого цеха',
    description: 'Развивай город и производство: добывай руду и энергию, превращай их в детали, строй здания и открывай исследования. Торговля приносит кредиты для дальнейшего роста.',
    actionTab: 'city',
    action: 'claim',
    actionLabel: 'Забрать запас',
    why: 'Стартовый резерв поможет построить первый литейный цех и наладить выпуск деталей.',
    hint: 'Забери запас и выбери место для литейного цеха.',
    reward: { credits: 100, ore: 50 },
  },
  {
    key: 'build_foundry',
    title: 'Построй литейный цех',
    description: 'Литейный цех превращает руду и энергию в детали. Построй его и дождись окончания строительства.',
    actionTab: 'build',
    action: 'build_foundry',
    actionLabel: 'Выбрать место',
    targetBuilding: 'foundry',
    why: 'Детали нужны для новых построек и улучшения Центра колонии.',
    hint: 'Выбери свободную клетку на карте, сравни связи с шахтой и энергетикой, затем нажми «Построить здесь». Ресурсы спишутся после подтверждения.',
    reward: { energy: 60, credits: 100 },
  },
  {
    key: 'first_smelt',
    title: 'Запусти первую плавку',
    description: 'Запусти один цикл плавки: шаг засчитывается сразу при запуске. Готовые детали поступят на склад после завершения цикла.',
    actionTab: 'city',
    action: 'production',
    actionLabel: 'К цехам',
    targetBuilding: 'foundry',
    why: 'Так ты получишь первые детали для развития колонии. Сравнивай расход ресурсов и время разных режимов.',
    hint: 'В разделе «Цеха» выбери стандартный сплав и запусти один цикл. Шаг засчитается сразу, а детали поступят после плавки.',
    reward: { parts: 15, credits: 100 },
  },
  {
    key: 'build_trade_hub',
    title: 'Построй торговый узел',
    description: 'Построй торговый узел и дождись его готовности. Он откроет контракты, которые обменивают ресурсы на кредиты. Рынок игроков откроется позже через исследование «Межколониальная торговля».',
    actionTab: 'build',
    action: 'build_trade_hub',
    actionLabel: 'Выбрать место',
    targetBuilding: 'trade_hub',
    why: 'Торговля превращает излишки ресурсов в кредиты для новых построек.',
    hint: 'Выбери свободную клетку, проверь цену и нажми «Построить здесь». После стройки забери награду.',
    reward: { credits: 200 },
  },
  {
    key: 'first_contract',
    title: 'Выполни первый контракт',
    description: 'Выполни один контракт: передай указанное количество руды или деталей и получи кредиты.',
    actionTab: 'city',
    action: 'contracts',
    actionLabel: 'К контрактам',
    why: 'Кредиты оплачивают строительство и исследования. Сохраняй часть ресурсов для ближайшего улучшения города.',
    hint: 'Для обучения хватит одной поставки. Выбери меньшую партию руды, а детали сохрани для улучшения базы.',
    reward: { ore: 350, parts: 20, crystals: 8, credits: 250 },
  },
  {
    key: 'hq2',
    title: 'Улучши базу до уровня 2',
    description: 'Улучши Центр колонии до уровня 2 и дождись окончания работ. Забери руду для плавки и стройки, а также первые очки науки для «Прикладной ксенологии».',
    actionTab: 'city',
    action: 'upgrade_hq',
    actionLabel: 'Открыть базу',
    targetBuilding: 'hq',
    why: 'Исследования увеличивают добычу и вместимость склада, улучшают производство и открывают новые здания.',
    hint: 'Нажми на Центр колонии на карте и выбери улучшение. Проверь стоимость рядом с кнопкой и дождись уровня 2.',
    reward: { ore: 350, science: 15, crystals: 20, cosmeticId: 'title_cadet' },
  },
];

type TutorialConditionState = { hq_level?: number | string | null };
type TutorialConditionBuilding = { type: string; level?: number | string | null; status: string };
type TutorialConditionStats = { foundry_jobs_started?: number | string | null; contracts_completed?: number | string | null };

/** Stable conditions shared by the server and tests of existing player progress. */
export function tutorialConditionMet(stepIndex: number, state: TutorialConditionState | null | undefined, buildings: readonly TutorialConditionBuilding[], stats?: TutorialConditionStats | null) {
  switch (stepIndex) {
    case 0: return true;
    case 1: return buildings.some((building) => building.type === 'foundry' && Number(building.level) >= 1 && building.status === 'active');
    case 2: return Number(stats?.foundry_jobs_started ?? 0) >= 1;
    case 3: return buildings.some((building) => building.type === 'trade_hub' && Number(building.level) >= 1 && building.status === 'active');
    case 4: return Number(stats?.contracts_completed ?? 0) >= 1;
    case 5: return Number(state?.hq_level ?? 1) >= 2;
    default: return false;
  }
}
