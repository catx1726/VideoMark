import type { AnalysisTemplate } from './analysisTemplate'

/**
 * 内置模板：lite 精简版（默认激活，4 域）与 cinema 电影学院版（《电影艺术》第三部分章节结构）
 * 细目文案为框架蓝本的中文精简表达；lite 每域细目 ≤ 9 以适配选择器数字键一级容量
 */
export const BUILT_IN_LITE_TEMPLATE: AnalysisTemplate = {
  id: 'lite',
  name: '精简版（4 域）',
  version: 1,
  domains: [
    {
      name: '剪辑节奏',
      color: '#F59E0B',
      categories: [
        { name: '转场', items: [{ name: '匹配剪辑' }, { name: '跳切' }, { name: '叠化' }, { name: '硬切' }] },
        { name: '节奏', items: [{ name: '快切' }, { name: '长镜头' }, { name: '变速' }] },
      ],
    },
    {
      name: '镜头景别',
      color: '#3B82F6',
      categories: [
        { name: '景别', items: [{ name: '特写' }, { name: '近景' }, { name: '中景' }, { name: '全景' }, { name: '远景' }] },
        { name: '运动', items: [{ name: '推' }, { name: '拉' }, { name: '摇' }, { name: '跟' }] },
      ],
    },
    {
      name: '声音转折',
      color: '#10B981',
      categories: [
        { name: '声音元素', items: [{ name: '对白' }, { name: '旁白' }, { name: '音乐' }, { name: '音效' }, { name: '静默' }] },
        { name: '声画关系', items: [{ name: '声画同步' }, { name: '声画对位' }, { name: '声音先入' }] },
      ],
    },
    {
      name: '叙事节点',
      color: '#EF4444',
      categories: [
        { name: '情节功能', items: [{ name: '铺垫' }, { name: '激励事件' }, { name: '转折' }, { name: '高潮' }, { name: '收束' }] },
        { name: '信息控制', items: [{ name: '伏笔' }, { name: '揭示' }, { name: '悬念' }] },
      ],
    },
  ],
}

export const BUILT_IN_CINEMA_TEMPLATE: AnalysisTemplate = {
  id: 'cinema',
  name: '电影学院版（《电影艺术》全树）',
  version: 1,
  domains: [
    {
      name: '场面调度',
      color: '#F59E0B',
      categories: [
        { name: '场景空间', items: [{ name: '布景置景' }, { name: '道具运用' }, { name: '空间比例' }] },
        { name: '构图', items: [{ name: '画框构图' }, { name: '前景后景' }, { name: '开放封闭形式' }] },
        { name: '表演调度', items: [{ name: '群众调度' }, { name: '肢体表达' }, { name: '面部表演' }] },
        { name: '光与色', items: [{ name: '低调光' }, { name: '高调光' }, { name: '色调设计' }] },
      ],
    },
    {
      name: '摄影',
      color: '#8B5CF6',
      categories: [
        { name: '镜头', items: [{ name: '变焦' }, { name: '广角' }, { name: '长焦' }, { name: '深焦' }, { name: '浅焦' }] },
        { name: '机位运动', items: [{ name: '手持' }, { name: '斯坦尼康' }, { name: '摇臂升降' }, { name: '轨道推拉' }] },
        { name: '帧率', items: [{ name: '升格慢动作' }, { name: '降格快动作' }, { name: '定格' }] },
      ],
    },
    {
      name: '剪辑',
      color: '#3B82F6',
      categories: [
        { name: '连贯性', items: [{ name: '正反打' }, { name: '视线匹配' }, { name: '动作衔接' }, { name: '轴线规则' }] },
        { name: '转场', items: [{ name: '硬切' }, { name: '叠化' }, { name: '划像' }, { name: '淡入淡出' }, { name: '匹配剪辑' }, { name: '跳切' }] },
        { name: '节奏结构', items: [{ name: '平行剪辑' }, { name: '交叉剪辑' }, { name: '蒙太奇' }, { name: '长镜头段落' }, { name: '闪回' }] },
      ],
    },
    {
      name: '声音',
      color: '#10B981',
      categories: [
        { name: '声音层次', items: [{ name: '对白' }, { name: '旁白' }, { name: '配乐' }, { name: '音效' }, { name: '环境声' }, { name: '静默' }] },
        { name: '声画关系', items: [{ name: '声画同步' }, { name: '声画对位' }, { name: '声音先入' }, { name: '声音延续' }, { name: '画外音' }] },
      ],
    },
    {
      name: '叙事',
      color: '#EF4444',
      categories: [
        { name: '情节功能', items: [{ name: '铺垫' }, { name: '激励事件' }, { name: '进展纠葛' }, { name: '危机' }, { name: '高潮' }, { name: '结局' }] },
        { name: '时间操作', items: [{ name: '闪回' }, { name: '闪前' }, { name: '省略' }, { name: '重复' }, { name: '延宕' }] },
        { name: '视点', items: [{ name: '主观视点' }, { name: '客观视点' }, { name: '全知视点' }, { name: '受限视点' }] },
      ],
    },
  ],
}

export const BUILT_IN_TEMPLATES: Record<string, AnalysisTemplate> = {
  lite: BUILT_IN_LITE_TEMPLATE,
  cinema: BUILT_IN_CINEMA_TEMPLATE,
}
