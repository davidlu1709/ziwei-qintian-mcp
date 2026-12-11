/**
 * MCP 工具定义与 JSON Schema（精简专业版，基于 iztro）
 */

const CONFIG_SCHEMA = {
  type: "object",
  description: "可选流派与排盘规则配置（仅对本次排盘生效）",
  properties: {
    algorithm: {
      type: "string",
      enum: ["default", "zhongzhou"],
      description: "安星流派：default（全书/通行默认）或 zhongzhou（中州派）",
    },
    yearDivide: {
      type: "string",
      enum: ["normal", "exact"],
      description: "年干支分界：normal（正月初一，默认）或 exact（立春）",
    },
    horoscopeDivide: {
      type: "string",
      enum: ["normal", "exact"],
      description: "运限分界：normal（正月初一，默认）或 exact（立春）",
    },
    ageDivide: {
      type: "string",
      enum: ["normal", "birthday"],
      description: "小限分界：normal（自然年，默认）或 birthday（生日）",
    },
    dayDivide: {
      type: "string",
      enum: ["forward", "current"],
      description: "晚子时(23:00-24:00)归属：forward（算次日，默认）或 current（算当日）",
    },
    mutagens: {
      type: "object",
      description:
        "自定义十天干四化表，如 {\"庚\": [\"太阳\", \"武曲\", \"太阴\", \"天同\"]}（依次为禄、权、科、忌）",
      additionalProperties: {
        type: "array",
        items: { type: "string" },
        minItems: 4,
        maxItems: 4,
      },
    },
  },
};

const BIRTH_PROPERTIES = {
  chartId: {
    type: "string",
    description:
      "可选。复用同会话中 generate_chart 返回的 chartId（若已传 birthDate 则无需传 chartId）",
  },
  name: {
    type: "string",
    description: "姓名或称呼（可选）",
  },
  gender: {
    type: "string",
    enum: ["male", "female", "男", "女"],
    description: "性别：male/男 或 female/女",
  },
  calendarType: {
    type: "string",
    enum: ["solar", "lunar"],
    default: "solar",
    description: "历法类型：solar（阳历，默认）或 lunar（农历）",
  },
  birthDate: {
    type: "string",
    description: "出生日期，格式 YYYY-MM-DD（如 1995-05-12）",
  },
  birthTime: {
    type: "string",
    description:
      "出生时间，支持 HH:mm（如 14:30、23:30）或中文时辰（如 午时、早子时、晚子时）；与 timeIndex 二选一",
  },
  timeIndex: {
    type: "integer",
    minimum: 0,
    maximum: 12,
    description:
      "时辰索引 0~12（0=早子00:00-01:00, 1=丑, ..., 6=午, ..., 11=亥, 12=晚子23:00-24:00）；与 birthTime 二选一",
  },
  isLeapMonth: {
    type: "boolean",
    default: false,
    description: "是否闰月（仅 calendarType=lunar 时生效）",
  },
  fixLeap: {
    type: "boolean",
    default: true,
    description: "闰月修正：true 时闰月15日(含)前算上月、后算下月",
  },
  astroType: {
    type: "string",
    enum: ["heaven", "earth", "human"],
    default: "heaven",
    description: "盘式（中州派天盘/地盘/人盘），默认 heaven",
  },
  language: {
    type: "string",
    enum: ["zh-CN", "zh-TW", "en-US", "ja-JP", "ko-KR", "vi-VN"],
    default: "zh-CN",
    description: "输出语言，默认 zh-CN",
  },
  config: CONFIG_SCHEMA,
};

const PERSON_OBJECT_SCHEMA = {
  type: "object",
  properties: {
    name: BIRTH_PROPERTIES.name,
    gender: BIRTH_PROPERTIES.gender,
    calendarType: BIRTH_PROPERTIES.calendarType,
    birthDate: BIRTH_PROPERTIES.birthDate,
    birthTime: BIRTH_PROPERTIES.birthTime,
    timeIndex: BIRTH_PROPERTIES.timeIndex,
    isLeapMonth: BIRTH_PROPERTIES.isLeapMonth,
    fixLeap: BIRTH_PROPERTIES.fixLeap,
    astroType: BIRTH_PROPERTIES.astroType,
    config: CONFIG_SCHEMA,
  },
  required: ["gender", "birthDate"],
};

const TOOLS = [
  {
    name: "generate_chart",
    description:
      "基于 iztro 生成精准紫微斗数本命盘。支持阳历/农历、闰月、早晚子时、全书/中州流派与自定义四化，返回四柱、五行局、命主身主、生年四化、完整十二宫星曜（含庙旺平陷、十二神、自化）及十二大限排布。",
    inputSchema: {
      type: "object",
      properties: {
        ...BIRTH_PROPERTIES,
        includeDecadalList: {
          type: "boolean",
          default: true,
          description: "是否包含按起运顺序排列的十二大限列表（默认 true）",
        },
        format: {
          type: "string",
          enum: ["json", "markdown"],
          default: "json",
          description: "输出格式：json（结构化数据，默认）或 markdown（易读表格）",
        },
      },
      required: ["gender", "birthDate"],
    },
  },
  {
    name: "get_horoscope",
    description:
      "计算指定日期的紫微斗数运限盘：包含大限、小限（虚岁）、流年、流月、流日、流时的落宫、叠宫映射、运限四化落宫、流曜分布，以及可选的本大限十年流年列表与全年流月列表。",
    inputSchema: {
      type: "object",
      properties: {
        ...BIRTH_PROPERTIES,
        targetDate: {
          type: "string",
          description: "目标阳历日期 YYYY-MM-DD（省略则默认今天）",
        },
        targetTime: {
          type: "string",
          description: "目标时间 HH:mm 或中文时辰（可选，用于精确算流时）",
        },
        targetTimeIndex: {
          type: "integer",
          minimum: 0,
          maximum: 12,
          description: "目标时辰索引 0~12（可选）",
        },
        includeYearlyList: {
          type: "boolean",
          default: false,
          description: "是否附带当前大限内的全部 10 个流年列表",
        },
        includeMonthlyList: {
          type: "boolean",
          default: false,
          description: "是否附带目标年份的全部流月列表",
        },
        format: {
          type: "string",
          enum: ["json", "markdown"],
          default: "json",
          description: "输出格式：json（默认）或 markdown",
        },
      },
    },
  },
  {
    name: "analyze_palace",
    description:
      "查询指定宫位或指定星曜所在宫位的深度盘面信息：三方四正（本宫/对宫/财帛位/官禄位）、前后夹宫、空宫借对宫主星、本宫宫干飞星四化（禄权科忌落宫与自化）以及他宫飞入本宫的四化。支持查本命盘或大限/流年/流月运限宫位。",
    inputSchema: {
      type: "object",
      properties: {
        ...BIRTH_PROPERTIES,
        palaceName: {
          type: "string",
          description:
            "目标宫位名（如 命宫、夫妻、财帛、官禄、福德、交友/仆役、迁移 等）或地支（如 寅、午）；与 starName 二选一，默认 命宫",
        },
        starName: {
          type: "string",
          description: "按星曜名称自动定位其所在宫位（如 紫微、贪狼、禄存）；仅 scope=origin 时生效",
        },
        scope: {
          type: "string",
          enum: ["origin", "decadal", "yearly", "monthly", "daily", "hourly"],
          default: "origin",
          description: "查询维度：origin（本命，默认）、decadal（大限）、yearly（流年）、monthly（流月）等",
        },
        targetDate: {
          type: "string",
          description: "当 scope 不是 origin 时的目标阳历日期 YYYY-MM-DD",
        },
        format: {
          type: "string",
          enum: ["json", "markdown"],
          default: "json",
          description: "输出格式：json（默认）或 markdown",
        },
      },
    },
  },
  {
    name: "compare_charts",
    description:
      "双盘合盘对照（精准盘面数据，不做主观或随机打分）：排出甲方与乙方本命盘，计算十二地支同宫叠宫对照、核心宫位（命/夫妻/财帛/官禄/福德/子女）互落关系，以及双方核心宫位宫干互飞四化落点。",
    inputSchema: {
      type: "object",
      properties: {
        personA: {
          ...PERSON_OBJECT_SCHEMA,
          description: "甲方出生信息",
        },
        personB: {
          ...PERSON_OBJECT_SCHEMA,
          description: "乙方出生信息",
        },
        config: CONFIG_SCHEMA,
      },
      required: ["personA", "personB"],
    },
  },
  {
    name: "render_chart_svg",
    description:
      "基于真实 iztro 排盘数据生成标准传统 4×4 方格紫微斗数命盘 SVG 图（寅宫左下顺时针布局，默认含红/蓝同号大字主辅星、ABCD 四化色标（A禄/B权/C科/D忌）、方格内离心向外箭头与向心指对宫箭头、身宫/来因宫标、大限区间、十二神、中宫命理摘要，可选叠加运限日期并保存到本地文件）。",
    inputSchema: {
      type: "object",
      properties: {
        ...BIRTH_PROPERTIES,
        targetDate: {
          type: "string",
          description: "可选。传入阳历日期 YYYY-MM-DD 可在命盘中叠加标出当日大限、小限、流年落宫与运限摘要",
        },
        theme: {
          type: "string",
          enum: ["classic", "paper", "dark"],
          default: "classic",
          description: "配色主题：classic（宣纸古风，默认）、paper（极简白底）、dark（暗色模式）",
        },
        outputPath: {
          type: "string",
          description: "可选。若指定文件路径（如 /path/to/chart.svg），直接写入 SVG 文件并返回路径",
        },
      },
    },
  },
];

module.exports = {
  TOOLS,
  CONFIG_SCHEMA,
  BIRTH_PROPERTIES,
};
