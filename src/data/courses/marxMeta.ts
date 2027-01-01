import type { ModuleMeta, SpineNode } from '../types';

export const MARX_MODULES: readonly ModuleMeta[] = [
  {
    id: 'm1',
    code: 'X1',
    titleZh: '导论 · 世界的物质性及发展规律',
    titleEn: 'Introduction · Materiality & Laws of the World',
    summaryZh: '三大组成与来源、2023 版基本特征「科学性与革命性的统一」、物质与意识、主观能动性三条件、唯物辩证法三大规律与矛盾普特关系',
    summaryEn: 'Sources & components, 2023 basic features, matter vs consciousness, three dialectical laws',
  },
  {
    id: 'm2',
    code: 'X2',
    titleZh: '实践与认识及其发展规律',
    titleEn: 'Practice, Cognition & Their Laws',
    summaryZh: '实践本质与三特征、「来动目检」、两次能动飞跃、真理的客观性与绝对相对统一、价值评价三特点、守正创新良性互动',
    summaryEn: 'Nature of practice, two leaps of cognition, truth & value, theory-practice innovation',
  },
  {
    id: 'm3',
    code: 'X3',
    titleZh: '人类社会及其发展规律',
    titleEn: 'Human Society & Its Laws of Development',
    summaryZh: '社会存在与社会意识、生产力与生产关系、经济基础与上层建筑、根本动力与直接动力、2023 版文化三作用、人民群众与群众路线',
    summaryEn: 'Social being vs consciousness, basic social contradictions, culture, the masses',
  },
  {
    id: 'm4',
    code: 'X4',
    titleZh: '资本主义的本质及规律',
    titleEn: 'Essence & Laws of Capitalism',
    summaryZh: '商品经济两条件、商品二因素与劳动二重性、价值量与劳动生产率、价值规律、劳动力成为商品与资本构成、劳动价值论当代深化',
    summaryEn: 'Commodity & dual labor, value magnitude, law of value, surplus value, capital composition',
  },
  {
    id: 'm5',
    code: 'X5',
    titleZh: '资本主义的发展及其趋势',
    titleEn: 'Development & Trends of Capitalism',
    summaryZh: '垄断与竞争、金融资本与金融寡头、国家垄断资本主义五种形式、经济全球化双重影响、21 世纪当代资本主义四大新特征',
    summaryEn: 'Monopoly & finance capital, state monopoly capitalism, globalization, new features of capitalism',
  },
  {
    id: 'm6',
    code: 'X6',
    titleZh: '社会主义发展及其规律 · 共产主义崇高理想',
    titleEn: 'Socialism & the Lofty Ideal of Communism',
    summaryZh: '从空想到科学与三次飞跃、「两个必然」与「两个决不会」、社会主义建设长期性四因、共产主义社会三大基本特征与两种理想统一',
    summaryEn: 'Three leaps of socialism, long-term construction, features of communist society',
  },
];

export const MARX_SPINE: readonly SpineNode[] = [
  {
    step: '01',
    mod: 'm2',
    titleZh: '实践轴 · 实践与认识',
    titleEn: 'Practice Axis · Practice & Cognition',
    subtitleZh: '实践是认识的来源、动力、目的和检验真理的唯一标准，实践、认识、再实践、再认识循环往复',
    subtitleEn: 'Practice is the source, driver, aim and sole test of truth in an endless cognitive cycle',
  },
  {
    step: '02',
    mod: 'm1',
    titleZh: '矛盾轴 · 对立统一',
    titleEn: 'Contradiction Axis · Unity of Opposites',
    subtitleZh: '世界统一于物质，对立统一规律是唯物辩证法的实质和核心，揭示发展的源泉和动力',
    subtitleEn: 'The world is unified in matter; the unity of opposites reveals the source of development',
  },
  {
    step: '03',
    mod: 'm3',
    titleZh: '双轴交汇 · 社会基本矛盾',
    titleEn: 'Axes Converge · Basic Social Contradictions',
    subtitleZh: '生产力决定生产关系、经济基础决定上层建筑，人民群众的实践是历史的创造力量',
    subtitleEn: 'Productive forces and economic base drive history through the practice of the masses',
  },
  {
    step: '04',
    mod: 'm6',
    titleZh: '历史趋势 · 两个必然',
    titleEn: 'Historical Trend · Two Inevitabilities',
    subtitleZh: '资本主义基本矛盾决定社会主义必然取代资本主义，「两个决不会」说明实现过程的长期性',
    subtitleEn: 'Capitalism’s basic contradiction makes socialism inevitable, yet its realization is long-term',
  },
];
