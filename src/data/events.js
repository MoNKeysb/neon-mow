// Map events, entered from docs/content/events.md (planner v2, 12 events).
// G.Data.events[id] = { id, name, text, acts?, options: [{ label, result, resultThen?, resultElse?, need?, effects }] }
// Run ops: src/engine/run.js (gold hp maxHp addCard removeRandom removeCard upgradeRandom duplicateRandom relic
// cardChoice chance). A chance option shows resultThen / resultElse (split from the md "result" column).
(function () {
  const EV = G.Data.events;
  function add(e) { EV[e.id] = e; }
  const leave = (result) => ({ label: '离开', result: result || '你转身离开。', effects: [] });

  add({ id: 'ev_vending', name: '霓虹售货机', text: '一台闪着粉光的售货机，投币口上贴着"今日特价"。', options: [
    { label: '投币（30 金）', need: { gold: 30 }, result: '掉出来一张还带着余温的卡。',
      effects: [{ op: 'gold', n: -30 }, { op: 'addCard', rarity: 'uncommon' }] },
    { label: '踢一脚', result: '你踢了售货机一脚。', resultThen: '掉出一张卡。', resultElse: '售货机放电，你受了 6 点伤害。',
      effects: [{ op: 'chance', p: 0.5, then: [{ op: 'addCard', rarity: 'common' }], else: [{ op: 'hp', n: -6 }] }] },
    leave('你没理它。'),
  ] });

  add({ id: 'ev_clinic', name: '地下诊所', text: '霓虹十字下，机械医生在擦手术刀。', options: [
    { label: '切除（50 金）', need: { gold: 50 }, result: '一张多余的牌被摘掉了。',
      effects: [{ op: 'gold', n: -50 }, { op: 'removeCard', prefer: ['strike', 'defend'] }] },
    { label: '神经强化（失去 7 生命）', result: '两张牌被强化了，就是头有点疼。',
      effects: [{ op: 'hp', n: -7 }, { op: 'upgradeRandom', n: 2 }] },
    leave(),
  ] });

  add({ id: 'ev_abyss', name: '数据深渊', acts: [2, 3], text: '一道向下延伸的数据瀑布，深处有东西在发光。', options: [
    { label: '跳下去（最大生命 -6）', result: '你捞上来一件遗物，身体却轻了一截。',
      effects: [{ op: 'maxHp', n: -6 }, { op: 'relic', rarity: 'uncommon' }] },
    { label: '伸手去抓（失去 10 生命）', result: '三张稀有卡在你掌心闪烁，选一张。',
      effects: [{ op: 'hp', n: -10 }, { op: 'cardChoice', rarity: 'rare' }] },
    leave(),
  ] });

  add({ id: 'ev_gambler', name: '赌徒', text: '"押多少？霓虹之神今天心情不错。"', options: [
    { label: '押 50 金', need: { gold: 50 }, result: '骰子落定。', resultThen: '赢了：拿回 120 金。', resultElse: '输了：钱没了。',
      effects: [{ op: 'gold', n: -50 }, { op: 'chance', p: 0.5, then: [{ op: 'gold', n: 120 }], else: [] }] },
    { label: '押上血（失去 12 生命）', result: '你用血换来一件遗物。',
      effects: [{ op: 'hp', n: -12 }, { op: 'relic', rarity: 'common' }] },
    leave(),
  ] });

  add({ id: 'ev_shrine', name: '霓虹神龛', text: '一尊用旧显示器拼成的神像，屏幕上滚动着祷文。', options: [
    { label: '祈祷', result: '你感觉好多了（回复 15 点生命）。', effects: [{ op: 'hp', n: 15 }] },
    { label: '献上防御', result: '神龛收下了一张防御，两张牌亮了起来。',
      effects: [{ op: 'removeCard', prefer: ['defend'] }, { op: 'upgradeRandom', n: 2 }] },
    leave(),
  ] });

  add({ id: 'ev_engineer', name: '流浪工程师', acts: [2, 3], text: '"我能把你的招式调校得更狠，就是收费不便宜。"', options: [
    { label: '委托（60 金）', need: { gold: 60 }, result: '他递给你一张已经改装好的流派卡。',
      effects: [{ op: 'gold', n: -60 }, { op: 'addCard', rarity: 'uncommon', school: 'main', upgraded: true }] },
    { label: '帮他修车（失去 6 生命）', result: '你被零件夹了手，换来 45 金。',
      effects: [{ op: 'hp', n: -6 }, { op: 'gold', n: 45 }] },
    leave(),
  ] });

  add({ id: 'ev_frozen_cache', name: '冰封储物箱', text: '一只被冻在冰里的补给箱。', options: [
    { label: '硬撬（失去 8 生命）', result: '冰碴划破了手，但箱子开了。',
      effects: [{ op: 'hp', n: -8 }, { op: 'relic', rarity: 'common' }] },
    { label: '等它化开', result: '冰化了，里面只有 30 金。', effects: [{ op: 'gold', n: 30 }] },
  ] });

  add({ id: 'ev_storm_tower', name: '雷暴高塔', text: '塔顶不断有闪电落下。', options: [
    { label: '爬上去接闪电（失去 10 生命）', result: '两张雷电卡烙进了你的牌组。',
      effects: [{ op: 'hp', n: -10 }, { op: 'addCard', rarity: 'common', school: 'lightning' }, { op: 'addCard', rarity: 'uncommon', school: 'lightning' }] },
    { label: '在塔下避雨', result: '你休息了一会儿（回复 8 点生命）。', effects: [{ op: 'hp', n: 8 }] },
  ] });

  add({ id: 'ev_fire_altar', name: '火焰祭坛', text: '永不熄灭的火盆，火光里浮着符文。', options: [
    { label: '把一张打击投进火里', result: '打击烧成了灰，灰里升起一张火焰卡。',
      effects: [{ op: 'removeCard', prefer: ['strike'] }, { op: 'addCard', rarity: 'uncommon', school: 'fire' }] },
    { label: '取暖', result: '回复 10 点生命。', effects: [{ op: 'hp', n: 10 }] },
  ] });

  add({ id: 'ev_scrapyard', name: '机械坟场', text: '成山的废弃无人机，有些指示灯还亮着。', options: [
    { label: '翻找（失去 5 生命）', result: '你拼出一张机械卡，还找到 20 金。',
      effects: [{ op: 'hp', n: -5 }, { op: 'addCard', rarity: 'common', school: 'mech' }, { op: 'gold', n: 20 }] },
    { label: '拆一台带走', result: '获得遗物"备用零件"（已拥有则改为 60 金）。', effects: [{ op: 'relic', id: 'spare_parts' }] },
    leave(),
  ] });

  add({ id: 'ev_mirror', name: '镜厅', acts: [2, 3], text: '无数面镜子映出无数个你。', options: [
    { label: '凝视镜像', result: '镜子里的一张牌走了出来——你多了一张它的复制品。', effects: [{ op: 'duplicateRandom' }] },
    { label: '打碎镜子（失去 5 生命）', result: '碎片带走了一张打击。',
      effects: [{ op: 'hp', n: -5 }, { op: 'removeCard', prefer: ['strike'] }] },
    leave(),
  ] });

  add({ id: 'ev_cold_spring', name: '寒泉', acts: [2, 3], text: '冒着白气的泉水，水面结着薄冰。', options: [
    { label: '浸泡', result: '最大生命 +5，并回复 5 点生命。', effects: [{ op: 'maxHp', n: 5 }, { op: 'hp', n: 5 }] },
    { label: '取一块寒冰', result: '寒冰化作一张冰霜卡。', effects: [{ op: 'addCard', rarity: 'uncommon', school: 'frost' }] },
  ] });
})();
