// @we-the-rebel-alliance/plugin-contract 0.0.0-beta.7. Built by scripts/build.mjs; do not edit.
import {
  DEFAULT_SERVICE_BRIDGE_SYMBOL,
  serviceTicket
} from "./chunk-ICUC4EBJ.js";
import {
  diffLazySignIn
} from "./chunk-V7A62WYV.js";
import {
  verifyGrant
} from "./chunk-KJQR2FT2.js";
import {
  acceptAnswer
} from "./chunk-K4U2YAK7.js";
import {
  evaluate,
  sessionRules
} from "./chunk-MJOUHKUN.js";
import {
  ACCOUNT_STATES,
  IDENTITY_MAX,
  REASON_MAX,
  SHORTFALL_FIXES,
  defaultEventLogPath,
  effectForMethod,
  isMutatingMethod,
  methodRequiresAsk,
  serverOf,
  toolAction
} from "./chunk-U5ANLSOW.js";
import {
  ACCOUNT_CATALOGUE,
  CONTRACT_CATALOGUES,
  CORE_CATALOGUE,
  PLUGIN_CATALOGUE,
  canonicalJson as canonicalJson2,
  validateBrickCatalogue,
  validateEvent,
  verifyAuditChain
} from "./chunk-JIHNFHOA.js";
import {
  maxBytesOf,
  methodAccounts,
  readInstalledManifest
} from "./chunk-EYQ3ES6H.js";
import {
  paramSchemaProblems
} from "./chunk-MBOISVE3.js";
import {
  checkOutput
} from "./chunk-CCAJWFXS.js";
import {
  DEFAULT_RESOURCE_TOKEN_SYMBOL,
  aliasProblem,
  isAlias,
  resourceToken
} from "./chunk-UDGINCEK.js";
import {
  isTraceparent
} from "./chunk-VQY7U5CB.js";
import {
  ERROR_CODES,
  GAP_REASONS,
  PAGE,
  REFUSAL_REASONS,
  URL_SCHEMES_MAX,
  eventHash,
  isEventKindIn,
  ownerProblems,
  removalProblems,
  sourceNamespace,
  thumbnailUrlProblems,
  urlSchemeProblem
} from "./chunk-I4YWFD4K.js";
import {
  BUS_EVENTS,
  METHOD_CLASSES,
  OPENCODE_RANGE,
  SERVICE_HOST_CAPABILITIES,
  SERVICE_PROTOCOL,
  SOURCE_CATEGORIES,
  hostInRange
} from "./chunk-H2QBSH25.js";
import {
  secretKinds
} from "./chunk-5V4PAK6V.js";
import {
  canonicalJson
} from "./chunk-4POW5ETC.js";
import {
  fromJSONSchema
} from "./chunk-J66ECIF7.js";
import {
  __commonJS,
  __require,
  __toESM
} from "./chunk-DI2KXSJK.js";

// node_modules/js-yaml/lib/js-yaml/common.js
var require_common = __commonJS({
  "node_modules/js-yaml/lib/js-yaml/common.js"(exports, module) {
    "use strict";
    function isNothing(subject) {
      return typeof subject === "undefined" || subject === null;
    }
    function isObject(subject) {
      return typeof subject === "object" && subject !== null;
    }
    function toArray(sequence) {
      if (Array.isArray(sequence)) return sequence;
      else if (isNothing(sequence)) return [];
      return [sequence];
    }
    function extend2(target, source) {
      var index, length, key, sourceKeys;
      if (source) {
        sourceKeys = Object.keys(source);
        for (index = 0, length = sourceKeys.length; index < length; index += 1) {
          key = sourceKeys[index];
          target[key] = source[key];
        }
      }
      return target;
    }
    function repeat(string, count) {
      var result = "", cycle;
      for (cycle = 0; cycle < count; cycle += 1) {
        result += string;
      }
      return result;
    }
    function isNegativeZero(number) {
      return number === 0 && Number.NEGATIVE_INFINITY === 1 / number;
    }
    module.exports.isNothing = isNothing;
    module.exports.isObject = isObject;
    module.exports.toArray = toArray;
    module.exports.repeat = repeat;
    module.exports.isNegativeZero = isNegativeZero;
    module.exports.extend = extend2;
  }
});

// node_modules/js-yaml/lib/js-yaml/exception.js
var require_exception = __commonJS({
  "node_modules/js-yaml/lib/js-yaml/exception.js"(exports, module) {
    "use strict";
    function YAMLException(reason, mark) {
      Error.call(this);
      this.name = "YAMLException";
      this.reason = reason;
      this.mark = mark;
      this.message = (this.reason || "(unknown reason)") + (this.mark ? " " + this.mark.toString() : "");
      if (Error.captureStackTrace) {
        Error.captureStackTrace(this, this.constructor);
      } else {
        this.stack = new Error().stack || "";
      }
    }
    YAMLException.prototype = Object.create(Error.prototype);
    YAMLException.prototype.constructor = YAMLException;
    YAMLException.prototype.toString = function toString2(compact) {
      var result = this.name + ": ";
      result += this.reason || "(unknown reason)";
      if (!compact && this.mark) {
        result += " " + this.mark.toString();
      }
      return result;
    };
    module.exports = YAMLException;
  }
});

// node_modules/js-yaml/lib/js-yaml/mark.js
var require_mark = __commonJS({
  "node_modules/js-yaml/lib/js-yaml/mark.js"(exports, module) {
    "use strict";
    var common = require_common();
    function Mark(name, buffer, position, line, column) {
      this.name = name;
      this.buffer = buffer;
      this.position = position;
      this.line = line;
      this.column = column;
    }
    Mark.prototype.getSnippet = function getSnippet(indent, maxLength) {
      var head, start, tail, end, snippet;
      if (!this.buffer) return null;
      indent = indent || 4;
      maxLength = maxLength || 75;
      head = "";
      start = this.position;
      while (start > 0 && "\0\r\n\x85\u2028\u2029".indexOf(this.buffer.charAt(start - 1)) === -1) {
        start -= 1;
        if (this.position - start > maxLength / 2 - 1) {
          head = " ... ";
          start += 5;
          break;
        }
      }
      tail = "";
      end = this.position;
      while (end < this.buffer.length && "\0\r\n\x85\u2028\u2029".indexOf(this.buffer.charAt(end)) === -1) {
        end += 1;
        if (end - this.position > maxLength / 2 - 1) {
          tail = " ... ";
          end -= 5;
          break;
        }
      }
      snippet = this.buffer.slice(start, end);
      return common.repeat(" ", indent) + head + snippet + tail + "\n" + common.repeat(" ", indent + this.position - start + head.length) + "^";
    };
    Mark.prototype.toString = function toString2(compact) {
      var snippet, where = "";
      if (this.name) {
        where += 'in "' + this.name + '" ';
      }
      where += "at line " + (this.line + 1) + ", column " + (this.column + 1);
      if (!compact) {
        snippet = this.getSnippet();
        if (snippet) {
          where += ":\n" + snippet;
        }
      }
      return where;
    };
    module.exports = Mark;
  }
});

// node_modules/js-yaml/lib/js-yaml/type.js
var require_type = __commonJS({
  "node_modules/js-yaml/lib/js-yaml/type.js"(exports, module) {
    "use strict";
    var YAMLException = require_exception();
    var TYPE_CONSTRUCTOR_OPTIONS = [
      "kind",
      "resolve",
      "construct",
      "instanceOf",
      "predicate",
      "represent",
      "defaultStyle",
      "styleAliases"
    ];
    var YAML_NODE_KINDS = [
      "scalar",
      "sequence",
      "mapping"
    ];
    function compileStyleAliases(map) {
      var result = {};
      if (map !== null) {
        Object.keys(map).forEach(function(style) {
          map[style].forEach(function(alias) {
            result[String(alias)] = style;
          });
        });
      }
      return result;
    }
    function Type(tag, options) {
      options = options || {};
      Object.keys(options).forEach(function(name) {
        if (TYPE_CONSTRUCTOR_OPTIONS.indexOf(name) === -1) {
          throw new YAMLException('Unknown option "' + name + '" is met in definition of "' + tag + '" YAML type.');
        }
      });
      this.tag = tag;
      this.kind = options["kind"] || null;
      this.resolve = options["resolve"] || function() {
        return true;
      };
      this.construct = options["construct"] || function(data2) {
        return data2;
      };
      this.instanceOf = options["instanceOf"] || null;
      this.predicate = options["predicate"] || null;
      this.represent = options["represent"] || null;
      this.defaultStyle = options["defaultStyle"] || null;
      this.styleAliases = compileStyleAliases(options["styleAliases"] || null);
      if (YAML_NODE_KINDS.indexOf(this.kind) === -1) {
        throw new YAMLException('Unknown kind "' + this.kind + '" is specified for "' + tag + '" YAML type.');
      }
    }
    module.exports = Type;
  }
});

// node_modules/js-yaml/lib/js-yaml/schema.js
var require_schema = __commonJS({
  "node_modules/js-yaml/lib/js-yaml/schema.js"(exports, module) {
    "use strict";
    var common = require_common();
    var YAMLException = require_exception();
    var Type = require_type();
    function compileList(schema, name, result) {
      var exclude = [];
      schema.include.forEach(function(includedSchema) {
        result = compileList(includedSchema, name, result);
      });
      schema[name].forEach(function(currentType) {
        result.forEach(function(previousType, previousIndex) {
          if (previousType.tag === currentType.tag && previousType.kind === currentType.kind) {
            exclude.push(previousIndex);
          }
        });
        result.push(currentType);
      });
      return result.filter(function(type, index) {
        return exclude.indexOf(index) === -1;
      });
    }
    function compileMap() {
      var result = {
        scalar: {},
        sequence: {},
        mapping: {},
        fallback: {}
      }, index, length;
      function collectType(type) {
        result[type.kind][type.tag] = result["fallback"][type.tag] = type;
      }
      for (index = 0, length = arguments.length; index < length; index += 1) {
        arguments[index].forEach(collectType);
      }
      return result;
    }
    function Schema(definition) {
      this.include = definition.include || [];
      this.implicit = definition.implicit || [];
      this.explicit = definition.explicit || [];
      this.implicit.forEach(function(type) {
        if (type.loadKind && type.loadKind !== "scalar") {
          throw new YAMLException("There is a non-scalar type in the implicit list of a schema. Implicit resolving of such types is not supported.");
        }
      });
      this.compiledImplicit = compileList(this, "implicit", []);
      this.compiledExplicit = compileList(this, "explicit", []);
      this.compiledTypeMap = compileMap(this.compiledImplicit, this.compiledExplicit);
    }
    Schema.DEFAULT = null;
    Schema.create = function createSchema() {
      var schemas, types2;
      switch (arguments.length) {
        case 1:
          schemas = Schema.DEFAULT;
          types2 = arguments[0];
          break;
        case 2:
          schemas = arguments[0];
          types2 = arguments[1];
          break;
        default:
          throw new YAMLException("Wrong number of arguments for Schema.create function");
      }
      schemas = common.toArray(schemas);
      types2 = common.toArray(types2);
      if (!schemas.every(function(schema) {
        return schema instanceof Schema;
      })) {
        throw new YAMLException("Specified list of super schemas (or a single Schema object) contains a non-Schema object.");
      }
      if (!types2.every(function(type) {
        return type instanceof Type;
      })) {
        throw new YAMLException("Specified list of YAML types (or a single Type object) contains a non-Type object.");
      }
      return new Schema({
        include: schemas,
        explicit: types2
      });
    };
    module.exports = Schema;
  }
});

// node_modules/js-yaml/lib/js-yaml/type/str.js
var require_str = __commonJS({
  "node_modules/js-yaml/lib/js-yaml/type/str.js"(exports, module) {
    "use strict";
    var Type = require_type();
    module.exports = new Type("tag:yaml.org,2002:str", {
      kind: "scalar",
      construct: function(data2) {
        return data2 !== null ? data2 : "";
      }
    });
  }
});

// node_modules/js-yaml/lib/js-yaml/type/seq.js
var require_seq = __commonJS({
  "node_modules/js-yaml/lib/js-yaml/type/seq.js"(exports, module) {
    "use strict";
    var Type = require_type();
    module.exports = new Type("tag:yaml.org,2002:seq", {
      kind: "sequence",
      construct: function(data2) {
        return data2 !== null ? data2 : [];
      }
    });
  }
});

// node_modules/js-yaml/lib/js-yaml/type/map.js
var require_map = __commonJS({
  "node_modules/js-yaml/lib/js-yaml/type/map.js"(exports, module) {
    "use strict";
    var Type = require_type();
    module.exports = new Type("tag:yaml.org,2002:map", {
      kind: "mapping",
      construct: function(data2) {
        return data2 !== null ? data2 : {};
      }
    });
  }
});

// node_modules/js-yaml/lib/js-yaml/schema/failsafe.js
var require_failsafe = __commonJS({
  "node_modules/js-yaml/lib/js-yaml/schema/failsafe.js"(exports, module) {
    "use strict";
    var Schema = require_schema();
    module.exports = new Schema({
      explicit: [
        require_str(),
        require_seq(),
        require_map()
      ]
    });
  }
});

// node_modules/js-yaml/lib/js-yaml/type/null.js
var require_null = __commonJS({
  "node_modules/js-yaml/lib/js-yaml/type/null.js"(exports, module) {
    "use strict";
    var Type = require_type();
    function resolveYamlNull(data2) {
      if (data2 === null) return true;
      var max = data2.length;
      return max === 1 && data2 === "~" || max === 4 && (data2 === "null" || data2 === "Null" || data2 === "NULL");
    }
    function constructYamlNull() {
      return null;
    }
    function isNull(object) {
      return object === null;
    }
    module.exports = new Type("tag:yaml.org,2002:null", {
      kind: "scalar",
      resolve: resolveYamlNull,
      construct: constructYamlNull,
      predicate: isNull,
      represent: {
        canonical: function() {
          return "~";
        },
        lowercase: function() {
          return "null";
        },
        uppercase: function() {
          return "NULL";
        },
        camelcase: function() {
          return "Null";
        }
      },
      defaultStyle: "lowercase"
    });
  }
});

// node_modules/js-yaml/lib/js-yaml/type/bool.js
var require_bool = __commonJS({
  "node_modules/js-yaml/lib/js-yaml/type/bool.js"(exports, module) {
    "use strict";
    var Type = require_type();
    function resolveYamlBoolean(data2) {
      if (data2 === null) return false;
      var max = data2.length;
      return max === 4 && (data2 === "true" || data2 === "True" || data2 === "TRUE") || max === 5 && (data2 === "false" || data2 === "False" || data2 === "FALSE");
    }
    function constructYamlBoolean(data2) {
      return data2 === "true" || data2 === "True" || data2 === "TRUE";
    }
    function isBoolean(object) {
      return Object.prototype.toString.call(object) === "[object Boolean]";
    }
    module.exports = new Type("tag:yaml.org,2002:bool", {
      kind: "scalar",
      resolve: resolveYamlBoolean,
      construct: constructYamlBoolean,
      predicate: isBoolean,
      represent: {
        lowercase: function(object) {
          return object ? "true" : "false";
        },
        uppercase: function(object) {
          return object ? "TRUE" : "FALSE";
        },
        camelcase: function(object) {
          return object ? "True" : "False";
        }
      },
      defaultStyle: "lowercase"
    });
  }
});

// node_modules/js-yaml/lib/js-yaml/type/int.js
var require_int = __commonJS({
  "node_modules/js-yaml/lib/js-yaml/type/int.js"(exports, module) {
    "use strict";
    var common = require_common();
    var Type = require_type();
    function isHexCode(c) {
      return 48 <= c && c <= 57 || 65 <= c && c <= 70 || 97 <= c && c <= 102;
    }
    function isOctCode(c) {
      return 48 <= c && c <= 55;
    }
    function isDecCode(c) {
      return 48 <= c && c <= 57;
    }
    function resolveYamlInteger(data2) {
      if (data2 === null) return false;
      var max = data2.length, index = 0, hasDigits = false, ch;
      if (!max) return false;
      ch = data2[index];
      if (ch === "-" || ch === "+") {
        ch = data2[++index];
      }
      if (ch === "0") {
        if (index + 1 === max) return true;
        ch = data2[++index];
        if (ch === "b") {
          index++;
          for (; index < max; index++) {
            ch = data2[index];
            if (ch === "_") continue;
            if (ch !== "0" && ch !== "1") return false;
            hasDigits = true;
          }
          return hasDigits && ch !== "_";
        }
        if (ch === "x") {
          index++;
          for (; index < max; index++) {
            ch = data2[index];
            if (ch === "_") continue;
            if (!isHexCode(data2.charCodeAt(index))) return false;
            hasDigits = true;
          }
          return hasDigits && ch !== "_";
        }
        for (; index < max; index++) {
          ch = data2[index];
          if (ch === "_") continue;
          if (!isOctCode(data2.charCodeAt(index))) return false;
          hasDigits = true;
        }
        return hasDigits && ch !== "_";
      }
      if (ch === "_") return false;
      for (; index < max; index++) {
        ch = data2[index];
        if (ch === "_") continue;
        if (ch === ":") break;
        if (!isDecCode(data2.charCodeAt(index))) {
          return false;
        }
        hasDigits = true;
      }
      if (!hasDigits || ch === "_") return false;
      if (ch !== ":") return true;
      return /^(:[0-5]?[0-9])+$/.test(data2.slice(index));
    }
    function constructYamlInteger(data2) {
      var value = data2, sign = 1, ch, base, digits = [];
      if (value.indexOf("_") !== -1) {
        value = value.replace(/_/g, "");
      }
      ch = value[0];
      if (ch === "-" || ch === "+") {
        if (ch === "-") sign = -1;
        value = value.slice(1);
        ch = value[0];
      }
      if (value === "0") return 0;
      if (ch === "0") {
        if (value[1] === "b") return sign * parseInt(value.slice(2), 2);
        if (value[1] === "x") return sign * parseInt(value, 16);
        return sign * parseInt(value, 8);
      }
      if (value.indexOf(":") !== -1) {
        value.split(":").forEach(function(v) {
          digits.unshift(parseInt(v, 10));
        });
        value = 0;
        base = 1;
        digits.forEach(function(d) {
          value += d * base;
          base *= 60;
        });
        return sign * value;
      }
      return sign * parseInt(value, 10);
    }
    function isInteger(object) {
      return Object.prototype.toString.call(object) === "[object Number]" && (object % 1 === 0 && !common.isNegativeZero(object));
    }
    module.exports = new Type("tag:yaml.org,2002:int", {
      kind: "scalar",
      resolve: resolveYamlInteger,
      construct: constructYamlInteger,
      predicate: isInteger,
      represent: {
        binary: function(obj) {
          return obj >= 0 ? "0b" + obj.toString(2) : "-0b" + obj.toString(2).slice(1);
        },
        octal: function(obj) {
          return obj >= 0 ? "0" + obj.toString(8) : "-0" + obj.toString(8).slice(1);
        },
        decimal: function(obj) {
          return obj.toString(10);
        },
        /* eslint-disable max-len */
        hexadecimal: function(obj) {
          return obj >= 0 ? "0x" + obj.toString(16).toUpperCase() : "-0x" + obj.toString(16).toUpperCase().slice(1);
        }
      },
      defaultStyle: "decimal",
      styleAliases: {
        binary: [2, "bin"],
        octal: [8, "oct"],
        decimal: [10, "dec"],
        hexadecimal: [16, "hex"]
      }
    });
  }
});

// node_modules/js-yaml/lib/js-yaml/type/float.js
var require_float = __commonJS({
  "node_modules/js-yaml/lib/js-yaml/type/float.js"(exports, module) {
    "use strict";
    var common = require_common();
    var Type = require_type();
    var YAML_FLOAT_PATTERN = new RegExp(
      // 2.5e4, 2.5 and integers
      "^(?:[-+]?(?:0|[1-9][0-9_]*)(?:\\.[0-9_]*)?(?:[eE][-+]?[0-9]+)?|\\.[0-9_]+(?:[eE][-+]?[0-9]+)?|[-+]?[0-9][0-9_]*(?::[0-5]?[0-9])+\\.[0-9_]*|[-+]?\\.(?:inf|Inf|INF)|\\.(?:nan|NaN|NAN))$"
    );
    function resolveYamlFloat(data2) {
      if (data2 === null) return false;
      if (!YAML_FLOAT_PATTERN.test(data2) || // Quick hack to not allow integers end with `_`
      // Probably should update regexp & check speed
      data2[data2.length - 1] === "_") {
        return false;
      }
      return true;
    }
    function constructYamlFloat(data2) {
      var value, sign, base, digits;
      value = data2.replace(/_/g, "").toLowerCase();
      sign = value[0] === "-" ? -1 : 1;
      digits = [];
      if ("+-".indexOf(value[0]) >= 0) {
        value = value.slice(1);
      }
      if (value === ".inf") {
        return sign === 1 ? Number.POSITIVE_INFINITY : Number.NEGATIVE_INFINITY;
      } else if (value === ".nan") {
        return NaN;
      } else if (value.indexOf(":") >= 0) {
        value.split(":").forEach(function(v) {
          digits.unshift(parseFloat(v, 10));
        });
        value = 0;
        base = 1;
        digits.forEach(function(d) {
          value += d * base;
          base *= 60;
        });
        return sign * value;
      }
      return sign * parseFloat(value, 10);
    }
    var SCIENTIFIC_WITHOUT_DOT = /^[-+]?[0-9]+e/;
    function representYamlFloat(object, style) {
      var res;
      if (isNaN(object)) {
        switch (style) {
          case "lowercase":
            return ".nan";
          case "uppercase":
            return ".NAN";
          case "camelcase":
            return ".NaN";
        }
      } else if (Number.POSITIVE_INFINITY === object) {
        switch (style) {
          case "lowercase":
            return ".inf";
          case "uppercase":
            return ".INF";
          case "camelcase":
            return ".Inf";
        }
      } else if (Number.NEGATIVE_INFINITY === object) {
        switch (style) {
          case "lowercase":
            return "-.inf";
          case "uppercase":
            return "-.INF";
          case "camelcase":
            return "-.Inf";
        }
      } else if (common.isNegativeZero(object)) {
        return "-0.0";
      }
      res = object.toString(10);
      return SCIENTIFIC_WITHOUT_DOT.test(res) ? res.replace("e", ".e") : res;
    }
    function isFloat(object) {
      return Object.prototype.toString.call(object) === "[object Number]" && (object % 1 !== 0 || common.isNegativeZero(object));
    }
    module.exports = new Type("tag:yaml.org,2002:float", {
      kind: "scalar",
      resolve: resolveYamlFloat,
      construct: constructYamlFloat,
      predicate: isFloat,
      represent: representYamlFloat,
      defaultStyle: "lowercase"
    });
  }
});

// node_modules/js-yaml/lib/js-yaml/schema/json.js
var require_json = __commonJS({
  "node_modules/js-yaml/lib/js-yaml/schema/json.js"(exports, module) {
    "use strict";
    var Schema = require_schema();
    module.exports = new Schema({
      include: [
        require_failsafe()
      ],
      implicit: [
        require_null(),
        require_bool(),
        require_int(),
        require_float()
      ]
    });
  }
});

// node_modules/js-yaml/lib/js-yaml/schema/core.js
var require_core = __commonJS({
  "node_modules/js-yaml/lib/js-yaml/schema/core.js"(exports, module) {
    "use strict";
    var Schema = require_schema();
    module.exports = new Schema({
      include: [
        require_json()
      ]
    });
  }
});

// node_modules/js-yaml/lib/js-yaml/type/timestamp.js
var require_timestamp = __commonJS({
  "node_modules/js-yaml/lib/js-yaml/type/timestamp.js"(exports, module) {
    "use strict";
    var Type = require_type();
    var YAML_DATE_REGEXP = new RegExp(
      "^([0-9][0-9][0-9][0-9])-([0-9][0-9])-([0-9][0-9])$"
    );
    var YAML_TIMESTAMP_REGEXP = new RegExp(
      "^([0-9][0-9][0-9][0-9])-([0-9][0-9]?)-([0-9][0-9]?)(?:[Tt]|[ \\t]+)([0-9][0-9]?):([0-9][0-9]):([0-9][0-9])(?:\\.([0-9]*))?(?:[ \\t]*(Z|([-+])([0-9][0-9]?)(?::([0-9][0-9]))?))?$"
    );
    function resolveYamlTimestamp(data2) {
      if (data2 === null) return false;
      if (YAML_DATE_REGEXP.exec(data2) !== null) return true;
      if (YAML_TIMESTAMP_REGEXP.exec(data2) !== null) return true;
      return false;
    }
    function constructYamlTimestamp(data2) {
      var match, year, month, day, hour, minute, second, fraction = 0, delta = null, tz_hour, tz_minute, date;
      match = YAML_DATE_REGEXP.exec(data2);
      if (match === null) match = YAML_TIMESTAMP_REGEXP.exec(data2);
      if (match === null) throw new Error("Date resolve error");
      year = +match[1];
      month = +match[2] - 1;
      day = +match[3];
      if (!match[4]) {
        return new Date(Date.UTC(year, month, day));
      }
      hour = +match[4];
      minute = +match[5];
      second = +match[6];
      if (match[7]) {
        fraction = match[7].slice(0, 3);
        while (fraction.length < 3) {
          fraction += "0";
        }
        fraction = +fraction;
      }
      if (match[9]) {
        tz_hour = +match[10];
        tz_minute = +(match[11] || 0);
        delta = (tz_hour * 60 + tz_minute) * 6e4;
        if (match[9] === "-") delta = -delta;
      }
      date = new Date(Date.UTC(year, month, day, hour, minute, second, fraction));
      if (delta) date.setTime(date.getTime() - delta);
      return date;
    }
    function representYamlTimestamp(object) {
      return object.toISOString();
    }
    module.exports = new Type("tag:yaml.org,2002:timestamp", {
      kind: "scalar",
      resolve: resolveYamlTimestamp,
      construct: constructYamlTimestamp,
      instanceOf: Date,
      represent: representYamlTimestamp
    });
  }
});

// node_modules/js-yaml/lib/js-yaml/type/merge.js
var require_merge = __commonJS({
  "node_modules/js-yaml/lib/js-yaml/type/merge.js"(exports, module) {
    "use strict";
    var Type = require_type();
    function resolveYamlMerge(data2) {
      return data2 === "<<" || data2 === null;
    }
    module.exports = new Type("tag:yaml.org,2002:merge", {
      kind: "scalar",
      resolve: resolveYamlMerge
    });
  }
});

// node_modules/js-yaml/lib/js-yaml/type/binary.js
var require_binary = __commonJS({
  "node_modules/js-yaml/lib/js-yaml/type/binary.js"(exports, module) {
    "use strict";
    var NodeBuffer;
    try {
      _require = __require;
      NodeBuffer = _require("buffer").Buffer;
    } catch (__) {
    }
    var _require;
    var Type = require_type();
    var BASE64_MAP = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=\n\r";
    function resolveYamlBinary(data2) {
      if (data2 === null) return false;
      var code, idx, bitlen = 0, max = data2.length, map = BASE64_MAP;
      for (idx = 0; idx < max; idx++) {
        code = map.indexOf(data2.charAt(idx));
        if (code > 64) continue;
        if (code < 0) return false;
        bitlen += 6;
      }
      return bitlen % 8 === 0;
    }
    function constructYamlBinary(data2) {
      var idx, tailbits, input = data2.replace(/[\r\n=]/g, ""), max = input.length, map = BASE64_MAP, bits = 0, result = [];
      for (idx = 0; idx < max; idx++) {
        if (idx % 4 === 0 && idx) {
          result.push(bits >> 16 & 255);
          result.push(bits >> 8 & 255);
          result.push(bits & 255);
        }
        bits = bits << 6 | map.indexOf(input.charAt(idx));
      }
      tailbits = max % 4 * 6;
      if (tailbits === 0) {
        result.push(bits >> 16 & 255);
        result.push(bits >> 8 & 255);
        result.push(bits & 255);
      } else if (tailbits === 18) {
        result.push(bits >> 10 & 255);
        result.push(bits >> 2 & 255);
      } else if (tailbits === 12) {
        result.push(bits >> 4 & 255);
      }
      if (NodeBuffer) {
        return NodeBuffer.from ? NodeBuffer.from(result) : new NodeBuffer(result);
      }
      return result;
    }
    function representYamlBinary(object) {
      var result = "", bits = 0, idx, tail, max = object.length, map = BASE64_MAP;
      for (idx = 0; idx < max; idx++) {
        if (idx % 3 === 0 && idx) {
          result += map[bits >> 18 & 63];
          result += map[bits >> 12 & 63];
          result += map[bits >> 6 & 63];
          result += map[bits & 63];
        }
        bits = (bits << 8) + object[idx];
      }
      tail = max % 3;
      if (tail === 0) {
        result += map[bits >> 18 & 63];
        result += map[bits >> 12 & 63];
        result += map[bits >> 6 & 63];
        result += map[bits & 63];
      } else if (tail === 2) {
        result += map[bits >> 10 & 63];
        result += map[bits >> 4 & 63];
        result += map[bits << 2 & 63];
        result += map[64];
      } else if (tail === 1) {
        result += map[bits >> 2 & 63];
        result += map[bits << 4 & 63];
        result += map[64];
        result += map[64];
      }
      return result;
    }
    function isBinary(object) {
      return NodeBuffer && NodeBuffer.isBuffer(object);
    }
    module.exports = new Type("tag:yaml.org,2002:binary", {
      kind: "scalar",
      resolve: resolveYamlBinary,
      construct: constructYamlBinary,
      predicate: isBinary,
      represent: representYamlBinary
    });
  }
});

// node_modules/js-yaml/lib/js-yaml/type/omap.js
var require_omap = __commonJS({
  "node_modules/js-yaml/lib/js-yaml/type/omap.js"(exports, module) {
    "use strict";
    var Type = require_type();
    var _hasOwnProperty = Object.prototype.hasOwnProperty;
    var _toString = Object.prototype.toString;
    function resolveYamlOmap(data2) {
      if (data2 === null) return true;
      var objectKeys = {}, index, length, pair, pairKey, pairHasKey, object = data2;
      for (index = 0, length = object.length; index < length; index += 1) {
        pair = object[index];
        pairHasKey = false;
        if (_toString.call(pair) !== "[object Object]") return false;
        for (pairKey in pair) {
          if (_hasOwnProperty.call(pair, pairKey)) {
            if (!pairHasKey) pairHasKey = true;
            else return false;
          }
        }
        if (!pairHasKey) return false;
        if (_hasOwnProperty.call(objectKeys, pairKey)) return false;
        Object.defineProperty(objectKeys, pairKey, { value: true });
      }
      return true;
    }
    function constructYamlOmap(data2) {
      return data2 !== null ? data2 : [];
    }
    module.exports = new Type("tag:yaml.org,2002:omap", {
      kind: "sequence",
      resolve: resolveYamlOmap,
      construct: constructYamlOmap
    });
  }
});

// node_modules/js-yaml/lib/js-yaml/type/pairs.js
var require_pairs = __commonJS({
  "node_modules/js-yaml/lib/js-yaml/type/pairs.js"(exports, module) {
    "use strict";
    var Type = require_type();
    var _toString = Object.prototype.toString;
    function resolveYamlPairs(data2) {
      if (data2 === null) return true;
      var index, length, pair, keys, result, object = data2;
      result = new Array(object.length);
      for (index = 0, length = object.length; index < length; index += 1) {
        pair = object[index];
        if (_toString.call(pair) !== "[object Object]") return false;
        keys = Object.keys(pair);
        if (keys.length !== 1) return false;
        result[index] = [keys[0], pair[keys[0]]];
      }
      return true;
    }
    function constructYamlPairs(data2) {
      if (data2 === null) return [];
      var index, length, pair, keys, result, object = data2;
      result = new Array(object.length);
      for (index = 0, length = object.length; index < length; index += 1) {
        pair = object[index];
        keys = Object.keys(pair);
        result[index] = [keys[0], pair[keys[0]]];
      }
      return result;
    }
    module.exports = new Type("tag:yaml.org,2002:pairs", {
      kind: "sequence",
      resolve: resolveYamlPairs,
      construct: constructYamlPairs
    });
  }
});

// node_modules/js-yaml/lib/js-yaml/type/set.js
var require_set = __commonJS({
  "node_modules/js-yaml/lib/js-yaml/type/set.js"(exports, module) {
    "use strict";
    var Type = require_type();
    var _hasOwnProperty = Object.prototype.hasOwnProperty;
    function resolveYamlSet(data2) {
      if (data2 === null) return true;
      var key, object = data2;
      for (key in object) {
        if (_hasOwnProperty.call(object, key)) {
          if (object[key] !== null) return false;
        }
      }
      return true;
    }
    function constructYamlSet(data2) {
      return data2 !== null ? data2 : {};
    }
    module.exports = new Type("tag:yaml.org,2002:set", {
      kind: "mapping",
      resolve: resolveYamlSet,
      construct: constructYamlSet
    });
  }
});

// node_modules/js-yaml/lib/js-yaml/schema/default_safe.js
var require_default_safe = __commonJS({
  "node_modules/js-yaml/lib/js-yaml/schema/default_safe.js"(exports, module) {
    "use strict";
    var Schema = require_schema();
    module.exports = new Schema({
      include: [
        require_core()
      ],
      implicit: [
        require_timestamp(),
        require_merge()
      ],
      explicit: [
        require_binary(),
        require_omap(),
        require_pairs(),
        require_set()
      ]
    });
  }
});

// node_modules/js-yaml/lib/js-yaml/type/js/undefined.js
var require_undefined = __commonJS({
  "node_modules/js-yaml/lib/js-yaml/type/js/undefined.js"(exports, module) {
    "use strict";
    var Type = require_type();
    function resolveJavascriptUndefined() {
      return true;
    }
    function constructJavascriptUndefined() {
      return void 0;
    }
    function representJavascriptUndefined() {
      return "";
    }
    function isUndefined(object) {
      return typeof object === "undefined";
    }
    module.exports = new Type("tag:yaml.org,2002:js/undefined", {
      kind: "scalar",
      resolve: resolveJavascriptUndefined,
      construct: constructJavascriptUndefined,
      predicate: isUndefined,
      represent: representJavascriptUndefined
    });
  }
});

// node_modules/js-yaml/lib/js-yaml/type/js/regexp.js
var require_regexp = __commonJS({
  "node_modules/js-yaml/lib/js-yaml/type/js/regexp.js"(exports, module) {
    "use strict";
    var Type = require_type();
    function resolveJavascriptRegExp(data2) {
      if (data2 === null) return false;
      if (data2.length === 0) return false;
      var regexp = data2, tail = /\/([gim]*)$/.exec(data2), modifiers = "";
      if (regexp[0] === "/") {
        if (tail) modifiers = tail[1];
        if (modifiers.length > 3) return false;
        if (regexp[regexp.length - modifiers.length - 1] !== "/") return false;
      }
      return true;
    }
    function constructJavascriptRegExp(data2) {
      var regexp = data2, tail = /\/([gim]*)$/.exec(data2), modifiers = "";
      if (regexp[0] === "/") {
        if (tail) modifiers = tail[1];
        regexp = regexp.slice(1, regexp.length - modifiers.length - 1);
      }
      return new RegExp(regexp, modifiers);
    }
    function representJavascriptRegExp(object) {
      var result = "/" + object.source + "/";
      if (object.global) result += "g";
      if (object.multiline) result += "m";
      if (object.ignoreCase) result += "i";
      return result;
    }
    function isRegExp(object) {
      return Object.prototype.toString.call(object) === "[object RegExp]";
    }
    module.exports = new Type("tag:yaml.org,2002:js/regexp", {
      kind: "scalar",
      resolve: resolveJavascriptRegExp,
      construct: constructJavascriptRegExp,
      predicate: isRegExp,
      represent: representJavascriptRegExp
    });
  }
});

// node_modules/js-yaml/lib/js-yaml/type/js/function.js
var require_function = __commonJS({
  "node_modules/js-yaml/lib/js-yaml/type/js/function.js"(exports, module) {
    "use strict";
    var esprima;
    try {
      _require = __require;
      esprima = _require("esprima");
    } catch (_) {
      if (typeof window !== "undefined") esprima = window.esprima;
    }
    var _require;
    var Type = require_type();
    function resolveJavascriptFunction(data2) {
      if (data2 === null) return false;
      try {
        var source = "(" + data2 + ")", ast = esprima.parse(source, { range: true });
        if (ast.type !== "Program" || ast.body.length !== 1 || ast.body[0].type !== "ExpressionStatement" || ast.body[0].expression.type !== "ArrowFunctionExpression" && ast.body[0].expression.type !== "FunctionExpression") {
          return false;
        }
        return true;
      } catch (err) {
        return false;
      }
    }
    function constructJavascriptFunction(data2) {
      var source = "(" + data2 + ")", ast = esprima.parse(source, { range: true }), params = [], body;
      if (ast.type !== "Program" || ast.body.length !== 1 || ast.body[0].type !== "ExpressionStatement" || ast.body[0].expression.type !== "ArrowFunctionExpression" && ast.body[0].expression.type !== "FunctionExpression") {
        throw new Error("Failed to resolve function");
      }
      ast.body[0].expression.params.forEach(function(param) {
        params.push(param.name);
      });
      body = ast.body[0].expression.body.range;
      if (ast.body[0].expression.body.type === "BlockStatement") {
        return new Function(params, source.slice(body[0] + 1, body[1] - 1));
      }
      return new Function(params, "return " + source.slice(body[0], body[1]));
    }
    function representJavascriptFunction(object) {
      return object.toString();
    }
    function isFunction(object) {
      return Object.prototype.toString.call(object) === "[object Function]";
    }
    module.exports = new Type("tag:yaml.org,2002:js/function", {
      kind: "scalar",
      resolve: resolveJavascriptFunction,
      construct: constructJavascriptFunction,
      predicate: isFunction,
      represent: representJavascriptFunction
    });
  }
});

// node_modules/js-yaml/lib/js-yaml/schema/default_full.js
var require_default_full = __commonJS({
  "node_modules/js-yaml/lib/js-yaml/schema/default_full.js"(exports, module) {
    "use strict";
    var Schema = require_schema();
    module.exports = Schema.DEFAULT = new Schema({
      include: [
        require_default_safe()
      ],
      explicit: [
        require_undefined(),
        require_regexp(),
        require_function()
      ]
    });
  }
});

// node_modules/js-yaml/lib/js-yaml/loader.js
var require_loader = __commonJS({
  "node_modules/js-yaml/lib/js-yaml/loader.js"(exports, module) {
    "use strict";
    var common = require_common();
    var YAMLException = require_exception();
    var Mark = require_mark();
    var DEFAULT_SAFE_SCHEMA = require_default_safe();
    var DEFAULT_FULL_SCHEMA = require_default_full();
    var _hasOwnProperty = Object.prototype.hasOwnProperty;
    var CONTEXT_FLOW_IN = 1;
    var CONTEXT_FLOW_OUT = 2;
    var CONTEXT_BLOCK_IN = 3;
    var CONTEXT_BLOCK_OUT = 4;
    var CHOMPING_CLIP = 1;
    var CHOMPING_STRIP = 2;
    var CHOMPING_KEEP = 3;
    var MAX_SEQ_KEY_ITEMS = 20;
    var MAX_SEQ_KEY_LENGTH = 256;
    var PATTERN_NON_PRINTABLE = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F-\x84\x86-\x9F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?:[^\uD800-\uDBFF]|^)[\uDC00-\uDFFF]/;
    var PATTERN_NON_ASCII_LINE_BREAKS = /[\x85\u2028\u2029]/;
    var PATTERN_FLOW_INDICATORS = /[,\[\]\{\}]/;
    var PATTERN_TAG_HANDLE = /^(?:!|!!|![a-z\-]+!)$/i;
    var PATTERN_TAG_URI = /^(?:!|[^,\[\]\{\}])(?:%[0-9a-f]{2}|[0-9a-z\-#;\/\?:@&=\+\$,_\.!~\*'\(\)\[\]])*$/i;
    function _class(obj) {
      return Object.prototype.toString.call(obj);
    }
    function is_EOL(c) {
      return c === 10 || c === 13;
    }
    function is_WHITE_SPACE(c) {
      return c === 9 || c === 32;
    }
    function is_WS_OR_EOL(c) {
      return c === 9 || c === 32 || c === 10 || c === 13;
    }
    function is_FLOW_INDICATOR(c) {
      return c === 44 || c === 91 || c === 93 || c === 123 || c === 125;
    }
    function fromHexCode(c) {
      var lc;
      if (48 <= c && c <= 57) {
        return c - 48;
      }
      lc = c | 32;
      if (97 <= lc && lc <= 102) {
        return lc - 97 + 10;
      }
      return -1;
    }
    function escapedHexLen(c) {
      if (c === 120) {
        return 2;
      }
      if (c === 117) {
        return 4;
      }
      if (c === 85) {
        return 8;
      }
      return 0;
    }
    function fromDecimalCode(c) {
      if (48 <= c && c <= 57) {
        return c - 48;
      }
      return -1;
    }
    function simpleEscapeSequence(c) {
      return c === 48 ? "\0" : c === 97 ? "\x07" : c === 98 ? "\b" : c === 116 ? "	" : c === 9 ? "	" : c === 110 ? "\n" : c === 118 ? "\v" : c === 102 ? "\f" : c === 114 ? "\r" : c === 101 ? "\x1B" : c === 32 ? " " : c === 34 ? '"' : c === 47 ? "/" : c === 92 ? "\\" : c === 78 ? "\x85" : c === 95 ? "\xA0" : c === 76 ? "\u2028" : c === 80 ? "\u2029" : "";
    }
    function charFromCodepoint(c) {
      if (c <= 65535) {
        return String.fromCharCode(c);
      }
      return String.fromCharCode(
        (c - 65536 >> 10) + 55296,
        (c - 65536 & 1023) + 56320
      );
    }
    function setProperty(object, key, value) {
      if (key === "__proto__") {
        Object.defineProperty(object, key, {
          configurable: true,
          enumerable: true,
          writable: true,
          value
        });
      } else {
        object[key] = value;
      }
    }
    var simpleEscapeCheck = new Array(256);
    var simpleEscapeMap = new Array(256);
    for (i2 = 0; i2 < 256; i2++) {
      simpleEscapeCheck[i2] = simpleEscapeSequence(i2) ? 1 : 0;
      simpleEscapeMap[i2] = simpleEscapeSequence(i2);
    }
    var i2;
    function State(input, options) {
      this.input = input;
      this.filename = options["filename"] || null;
      this.schema = options["schema"] || DEFAULT_FULL_SCHEMA;
      this.onWarning = options["onWarning"] || null;
      this.legacy = options["legacy"] || false;
      this.json = options["json"] || false;
      this.listener = options["listener"] || null;
      this.maxTotalMergeKeys = typeof options["maxTotalMergeKeys"] === "number" ? options["maxTotalMergeKeys"] : 1e4;
      this.implicitTypes = this.schema.compiledImplicit;
      this.typeMap = this.schema.compiledTypeMap;
      this.length = input.length;
      this.position = 0;
      this.line = 0;
      this.lineStart = 0;
      this.lineIndent = 0;
      this.totalMergeKeys = 0;
      this.documents = [];
    }
    function generateError(state, message) {
      return new YAMLException(
        message,
        new Mark(state.filename, state.input, state.position, state.line, state.position - state.lineStart)
      );
    }
    function throwError(state, message) {
      throw generateError(state, message);
    }
    function throwWarning(state, message) {
      if (state.onWarning) {
        state.onWarning.call(null, generateError(state, message));
      }
    }
    var directiveHandlers = {
      YAML: function handleYamlDirective(state, name, args) {
        var match, major, minor;
        if (state.version !== null) {
          throwError(state, "duplication of %YAML directive");
        }
        if (args.length !== 1) {
          throwError(state, "YAML directive accepts exactly one argument");
        }
        match = /^([0-9]+)\.([0-9]+)$/.exec(args[0]);
        if (match === null) {
          throwError(state, "ill-formed argument of the YAML directive");
        }
        major = parseInt(match[1], 10);
        minor = parseInt(match[2], 10);
        if (major !== 1) {
          throwError(state, "unacceptable YAML version of the document");
        }
        state.version = args[0];
        state.checkLineBreaks = minor < 2;
        if (minor !== 1 && minor !== 2) {
          throwWarning(state, "unsupported YAML version of the document");
        }
      },
      TAG: function handleTagDirective(state, name, args) {
        var handle, prefix;
        if (args.length !== 2) {
          throwError(state, "TAG directive accepts exactly two arguments");
        }
        handle = args[0];
        prefix = args[1];
        if (!PATTERN_TAG_HANDLE.test(handle)) {
          throwError(state, "ill-formed tag handle (first argument) of the TAG directive");
        }
        if (_hasOwnProperty.call(state.tagMap, handle)) {
          throwError(state, 'there is a previously declared suffix for "' + handle + '" tag handle');
        }
        if (!PATTERN_TAG_URI.test(prefix)) {
          throwError(state, "ill-formed tag prefix (second argument) of the TAG directive");
        }
        state.tagMap[handle] = prefix;
      }
    };
    function captureSegment(state, start, end, checkJson) {
      var _position, _length, _character, _result;
      if (start < end) {
        _result = state.input.slice(start, end);
        if (checkJson) {
          for (_position = 0, _length = _result.length; _position < _length; _position += 1) {
            _character = _result.charCodeAt(_position);
            if (!(_character === 9 || 32 <= _character && _character <= 1114111)) {
              throwError(state, "expected valid JSON character");
            }
          }
        } else if (PATTERN_NON_PRINTABLE.test(_result)) {
          throwError(state, "the stream contains non-printable characters");
        }
        state.result += _result;
      }
    }
    function chargeMergeWork(state) {
      state.totalMergeKeys += 1;
      if (state.maxTotalMergeKeys !== -1 && state.totalMergeKeys > state.maxTotalMergeKeys) {
        throwError(state, "merge keys exceeded maxTotalMergeKeys (" + state.maxTotalMergeKeys + ")");
      }
    }
    function mergeMappings(state, destination, source, overridableKeys) {
      var sourceKeys, key, index, quantity;
      if (!common.isObject(source)) {
        throwError(state, "cannot merge mappings; the provided source object is unacceptable");
      }
      chargeMergeWork(state);
      sourceKeys = Object.keys(source);
      for (index = 0, quantity = sourceKeys.length; index < quantity; index += 1) {
        key = sourceKeys[index];
        chargeMergeWork(state);
        if (!_hasOwnProperty.call(destination, key)) {
          setProperty(destination, key, source[key]);
          overridableKeys[key] = true;
        }
      }
    }
    function normalizeKey(key) {
      var result, index, item, remaining, cls, part;
      if (Array.isArray(key)) {
        result = "";
        for (index = 0; index < key.length; index += 1) {
          if (index === MAX_SEQ_KEY_ITEMS || result.length === MAX_SEQ_KEY_LENGTH) return result + "...";
          item = key[index];
          if (Array.isArray(item)) return null;
          if (index > 0) result += ",";
          remaining = MAX_SEQ_KEY_LENGTH - result.length;
          if (item === null || typeof item === "undefined") {
            item = "";
          } else if (typeof item === "object") {
            cls = _class(item);
            if (cls === "[object Object]") item = "[object Object]";
            else if (cls === "[object Uint8Array]") item = "[Binary]";
          }
          part = String(item);
          if (part.length > remaining) return result + part.slice(0, remaining) + "...";
          result += part;
        }
        return result;
      }
      if (typeof key === "object" && key !== null) {
        cls = _class(key);
        if (cls === "[object Object]") return "[object Object]";
        if (cls === "[object Uint8Array]") return null;
      }
      return String(key);
    }
    function storeMappingPair(state, _result, overridableKeys, keyTag, keyNode, valueNode, startLine, startPos) {
      var index, quantity, normalizedKey;
      normalizedKey = normalizeKey(keyNode);
      if (normalizedKey === null) {
        throwError(state, Array.isArray(keyNode) ? "nested arrays are not supported inside keys" : "binary keys are not supported");
      }
      keyNode = normalizedKey;
      if (_result === null) {
        _result = {};
      }
      if (keyTag === "tag:yaml.org,2002:merge") {
        if (Array.isArray(valueNode)) {
          if (valueNode.length > 100) {
            throwError(state, "abnormal merge sequence size");
          }
          for (index = 0, quantity = valueNode.length; index < quantity; index += 1) {
            mergeMappings(state, _result, valueNode[index], overridableKeys);
          }
        } else {
          mergeMappings(state, _result, valueNode, overridableKeys);
        }
      } else {
        if (!state.json && !_hasOwnProperty.call(overridableKeys, keyNode) && _hasOwnProperty.call(_result, keyNode)) {
          state.line = startLine || state.line;
          state.position = startPos || state.position;
          throwError(state, "duplicated mapping key");
        }
        setProperty(_result, keyNode, valueNode);
        delete overridableKeys[keyNode];
      }
      return _result;
    }
    function readLineBreak(state) {
      var ch;
      ch = state.input.charCodeAt(state.position);
      if (ch === 10) {
        state.position++;
      } else if (ch === 13) {
        state.position++;
        if (state.input.charCodeAt(state.position) === 10) {
          state.position++;
        }
      } else {
        throwError(state, "a line break is expected");
      }
      state.line += 1;
      state.lineStart = state.position;
    }
    function skipSeparationSpace(state, allowComments, checkIndent) {
      var lineBreaks = 0, ch = state.input.charCodeAt(state.position);
      while (ch !== 0) {
        while (is_WHITE_SPACE(ch)) {
          ch = state.input.charCodeAt(++state.position);
        }
        if (allowComments && ch === 35) {
          do {
            ch = state.input.charCodeAt(++state.position);
          } while (ch !== 10 && ch !== 13 && ch !== 0);
        }
        if (is_EOL(ch)) {
          readLineBreak(state);
          ch = state.input.charCodeAt(state.position);
          lineBreaks++;
          state.lineIndent = 0;
          while (ch === 32) {
            state.lineIndent++;
            ch = state.input.charCodeAt(++state.position);
          }
        } else {
          break;
        }
      }
      if (checkIndent !== -1 && lineBreaks !== 0 && state.lineIndent < checkIndent) {
        throwWarning(state, "deficient indentation");
      }
      return lineBreaks;
    }
    function testDocumentSeparator(state) {
      var _position = state.position, ch;
      ch = state.input.charCodeAt(_position);
      if ((ch === 45 || ch === 46) && ch === state.input.charCodeAt(_position + 1) && ch === state.input.charCodeAt(_position + 2)) {
        _position += 3;
        ch = state.input.charCodeAt(_position);
        if (ch === 0 || is_WS_OR_EOL(ch)) {
          return true;
        }
      }
      return false;
    }
    function writeFoldedLines(state, count) {
      if (count === 1) {
        state.result += " ";
      } else if (count > 1) {
        state.result += common.repeat("\n", count - 1);
      }
    }
    function readPlainScalar(state, nodeIndent, withinFlowCollection) {
      var preceding, following, captureStart, captureEnd, hasPendingContent, _line, _lineStart, _lineIndent, _kind = state.kind, _result = state.result, ch;
      ch = state.input.charCodeAt(state.position);
      if (is_WS_OR_EOL(ch) || is_FLOW_INDICATOR(ch) || ch === 35 || ch === 38 || ch === 42 || ch === 33 || ch === 124 || ch === 62 || ch === 39 || ch === 34 || ch === 37 || ch === 64 || ch === 96) {
        return false;
      }
      if (ch === 63 || ch === 45) {
        following = state.input.charCodeAt(state.position + 1);
        if (is_WS_OR_EOL(following) || withinFlowCollection && is_FLOW_INDICATOR(following)) {
          return false;
        }
      }
      state.kind = "scalar";
      state.result = "";
      captureStart = captureEnd = state.position;
      hasPendingContent = false;
      while (ch !== 0) {
        if (ch === 58) {
          following = state.input.charCodeAt(state.position + 1);
          if (is_WS_OR_EOL(following) || withinFlowCollection && is_FLOW_INDICATOR(following)) {
            break;
          }
        } else if (ch === 35) {
          preceding = state.input.charCodeAt(state.position - 1);
          if (is_WS_OR_EOL(preceding)) {
            break;
          }
        } else if (state.position === state.lineStart && testDocumentSeparator(state) || withinFlowCollection && is_FLOW_INDICATOR(ch)) {
          break;
        } else if (is_EOL(ch)) {
          _line = state.line;
          _lineStart = state.lineStart;
          _lineIndent = state.lineIndent;
          skipSeparationSpace(state, false, -1);
          if (state.lineIndent >= nodeIndent) {
            hasPendingContent = true;
            ch = state.input.charCodeAt(state.position);
            continue;
          } else {
            state.position = captureEnd;
            state.line = _line;
            state.lineStart = _lineStart;
            state.lineIndent = _lineIndent;
            break;
          }
        }
        if (hasPendingContent) {
          captureSegment(state, captureStart, captureEnd, false);
          writeFoldedLines(state, state.line - _line);
          captureStart = captureEnd = state.position;
          hasPendingContent = false;
        }
        if (!is_WHITE_SPACE(ch)) {
          captureEnd = state.position + 1;
        }
        ch = state.input.charCodeAt(++state.position);
      }
      captureSegment(state, captureStart, captureEnd, false);
      if (state.result) {
        return true;
      }
      state.kind = _kind;
      state.result = _result;
      return false;
    }
    function readSingleQuotedScalar(state, nodeIndent) {
      var ch, captureStart, captureEnd;
      ch = state.input.charCodeAt(state.position);
      if (ch !== 39) {
        return false;
      }
      state.kind = "scalar";
      state.result = "";
      state.position++;
      captureStart = captureEnd = state.position;
      while ((ch = state.input.charCodeAt(state.position)) !== 0) {
        if (ch === 39) {
          captureSegment(state, captureStart, state.position, true);
          ch = state.input.charCodeAt(++state.position);
          if (ch === 39) {
            captureStart = state.position;
            state.position++;
            captureEnd = state.position;
          } else {
            return true;
          }
        } else if (is_EOL(ch)) {
          captureSegment(state, captureStart, captureEnd, true);
          writeFoldedLines(state, skipSeparationSpace(state, false, nodeIndent));
          captureStart = captureEnd = state.position;
        } else if (state.position === state.lineStart && testDocumentSeparator(state)) {
          throwError(state, "unexpected end of the document within a single quoted scalar");
        } else {
          state.position++;
          captureEnd = state.position;
        }
      }
      throwError(state, "unexpected end of the stream within a single quoted scalar");
    }
    function readDoubleQuotedScalar(state, nodeIndent) {
      var captureStart, captureEnd, hexLength, hexResult, tmp, ch;
      ch = state.input.charCodeAt(state.position);
      if (ch !== 34) {
        return false;
      }
      state.kind = "scalar";
      state.result = "";
      state.position++;
      captureStart = captureEnd = state.position;
      while ((ch = state.input.charCodeAt(state.position)) !== 0) {
        if (ch === 34) {
          captureSegment(state, captureStart, state.position, true);
          state.position++;
          return true;
        } else if (ch === 92) {
          captureSegment(state, captureStart, state.position, true);
          ch = state.input.charCodeAt(++state.position);
          if (is_EOL(ch)) {
            skipSeparationSpace(state, false, nodeIndent);
          } else if (ch < 256 && simpleEscapeCheck[ch]) {
            state.result += simpleEscapeMap[ch];
            state.position++;
          } else if ((tmp = escapedHexLen(ch)) > 0) {
            hexLength = tmp;
            hexResult = 0;
            for (; hexLength > 0; hexLength--) {
              ch = state.input.charCodeAt(++state.position);
              if ((tmp = fromHexCode(ch)) >= 0) {
                hexResult = (hexResult << 4) + tmp;
              } else {
                throwError(state, "expected hexadecimal character");
              }
            }
            state.result += charFromCodepoint(hexResult);
            state.position++;
          } else {
            throwError(state, "unknown escape sequence");
          }
          captureStart = captureEnd = state.position;
        } else if (is_EOL(ch)) {
          captureSegment(state, captureStart, captureEnd, true);
          writeFoldedLines(state, skipSeparationSpace(state, false, nodeIndent));
          captureStart = captureEnd = state.position;
        } else if (state.position === state.lineStart && testDocumentSeparator(state)) {
          throwError(state, "unexpected end of the document within a double quoted scalar");
        } else {
          state.position++;
          captureEnd = state.position;
        }
      }
      throwError(state, "unexpected end of the stream within a double quoted scalar");
    }
    function readFlowCollection(state, nodeIndent) {
      var readNext = true, _line, _tag = state.tag, _result, _anchor = state.anchor, following, terminator, isPair, isExplicitPair, isMapping, overridableKeys = {}, keyNode, keyTag, valueNode, ch;
      ch = state.input.charCodeAt(state.position);
      if (ch === 91) {
        terminator = 93;
        isMapping = false;
        _result = [];
      } else if (ch === 123) {
        terminator = 125;
        isMapping = true;
        _result = {};
      } else {
        return false;
      }
      if (state.anchor !== null) {
        state.anchorMap[state.anchor] = _result;
      }
      ch = state.input.charCodeAt(++state.position);
      while (ch !== 0) {
        skipSeparationSpace(state, true, nodeIndent);
        ch = state.input.charCodeAt(state.position);
        if (ch === terminator) {
          state.position++;
          state.tag = _tag;
          state.anchor = _anchor;
          state.kind = isMapping ? "mapping" : "sequence";
          state.result = _result;
          return true;
        } else if (!readNext) {
          throwError(state, "missed comma between flow collection entries");
        }
        keyTag = keyNode = valueNode = null;
        isPair = isExplicitPair = false;
        if (ch === 63) {
          following = state.input.charCodeAt(state.position + 1);
          if (is_WS_OR_EOL(following)) {
            isPair = isExplicitPair = true;
            state.position++;
            skipSeparationSpace(state, true, nodeIndent);
          }
        }
        _line = state.line;
        composeNode(state, nodeIndent, CONTEXT_FLOW_IN, false, true);
        keyTag = state.tag;
        keyNode = state.result;
        skipSeparationSpace(state, true, nodeIndent);
        ch = state.input.charCodeAt(state.position);
        if ((isExplicitPair || state.line === _line) && ch === 58) {
          isPair = true;
          ch = state.input.charCodeAt(++state.position);
          skipSeparationSpace(state, true, nodeIndent);
          composeNode(state, nodeIndent, CONTEXT_FLOW_IN, false, true);
          valueNode = state.result;
        }
        if (isMapping) {
          storeMappingPair(state, _result, overridableKeys, keyTag, keyNode, valueNode);
        } else if (isPair) {
          _result.push(storeMappingPair(state, null, overridableKeys, keyTag, keyNode, valueNode));
        } else {
          _result.push(keyNode);
        }
        skipSeparationSpace(state, true, nodeIndent);
        ch = state.input.charCodeAt(state.position);
        if (ch === 44) {
          readNext = true;
          ch = state.input.charCodeAt(++state.position);
        } else {
          readNext = false;
        }
      }
      throwError(state, "unexpected end of the stream within a flow collection");
    }
    function readBlockScalar(state, nodeIndent) {
      var captureStart, folding, chomping = CHOMPING_CLIP, didReadContent = false, detectedIndent = false, textIndent = nodeIndent, emptyLines = 0, atMoreIndented = false, tmp, ch;
      ch = state.input.charCodeAt(state.position);
      if (ch === 124) {
        folding = false;
      } else if (ch === 62) {
        folding = true;
      } else {
        return false;
      }
      state.kind = "scalar";
      state.result = "";
      while (ch !== 0) {
        ch = state.input.charCodeAt(++state.position);
        if (ch === 43 || ch === 45) {
          if (CHOMPING_CLIP === chomping) {
            chomping = ch === 43 ? CHOMPING_KEEP : CHOMPING_STRIP;
          } else {
            throwError(state, "repeat of a chomping mode identifier");
          }
        } else if ((tmp = fromDecimalCode(ch)) >= 0) {
          if (tmp === 0) {
            throwError(state, "bad explicit indentation width of a block scalar; it cannot be less than one");
          } else if (!detectedIndent) {
            textIndent = nodeIndent + tmp - 1;
            detectedIndent = true;
          } else {
            throwError(state, "repeat of an indentation width identifier");
          }
        } else {
          break;
        }
      }
      if (is_WHITE_SPACE(ch)) {
        do {
          ch = state.input.charCodeAt(++state.position);
        } while (is_WHITE_SPACE(ch));
        if (ch === 35) {
          do {
            ch = state.input.charCodeAt(++state.position);
          } while (!is_EOL(ch) && ch !== 0);
        }
      }
      while (ch !== 0) {
        readLineBreak(state);
        state.lineIndent = 0;
        ch = state.input.charCodeAt(state.position);
        while ((!detectedIndent || state.lineIndent < textIndent) && ch === 32) {
          state.lineIndent++;
          ch = state.input.charCodeAt(++state.position);
        }
        if (!detectedIndent && state.lineIndent > textIndent) {
          textIndent = state.lineIndent;
        }
        if (is_EOL(ch)) {
          emptyLines++;
          continue;
        }
        if (state.lineIndent < textIndent) {
          if (chomping === CHOMPING_KEEP) {
            state.result += common.repeat("\n", didReadContent ? 1 + emptyLines : emptyLines);
          } else if (chomping === CHOMPING_CLIP) {
            if (didReadContent) {
              state.result += "\n";
            }
          }
          break;
        }
        if (folding) {
          if (is_WHITE_SPACE(ch)) {
            atMoreIndented = true;
            state.result += common.repeat("\n", didReadContent ? 1 + emptyLines : emptyLines);
          } else if (atMoreIndented) {
            atMoreIndented = false;
            state.result += common.repeat("\n", emptyLines + 1);
          } else if (emptyLines === 0) {
            if (didReadContent) {
              state.result += " ";
            }
          } else {
            state.result += common.repeat("\n", emptyLines);
          }
        } else {
          state.result += common.repeat("\n", didReadContent ? 1 + emptyLines : emptyLines);
        }
        didReadContent = true;
        detectedIndent = true;
        emptyLines = 0;
        captureStart = state.position;
        while (!is_EOL(ch) && ch !== 0) {
          ch = state.input.charCodeAt(++state.position);
        }
        captureSegment(state, captureStart, state.position, false);
      }
      return true;
    }
    function readBlockSequence(state, nodeIndent) {
      var _line, _tag = state.tag, _anchor = state.anchor, _result = [], following, detected = false, ch;
      if (state.anchor !== null) {
        state.anchorMap[state.anchor] = _result;
      }
      ch = state.input.charCodeAt(state.position);
      while (ch !== 0) {
        if (ch !== 45) {
          break;
        }
        following = state.input.charCodeAt(state.position + 1);
        if (!is_WS_OR_EOL(following)) {
          break;
        }
        detected = true;
        state.position++;
        if (skipSeparationSpace(state, true, -1)) {
          if (state.lineIndent <= nodeIndent) {
            _result.push(null);
            ch = state.input.charCodeAt(state.position);
            continue;
          }
        }
        _line = state.line;
        composeNode(state, nodeIndent, CONTEXT_BLOCK_IN, false, true);
        _result.push(state.result);
        skipSeparationSpace(state, true, -1);
        ch = state.input.charCodeAt(state.position);
        if ((state.line === _line || state.lineIndent > nodeIndent) && ch !== 0) {
          throwError(state, "bad indentation of a sequence entry");
        } else if (state.lineIndent < nodeIndent) {
          break;
        }
      }
      if (detected) {
        state.tag = _tag;
        state.anchor = _anchor;
        state.kind = "sequence";
        state.result = _result;
        return true;
      }
      return false;
    }
    function readBlockMapping(state, nodeIndent, flowIndent) {
      var following, allowCompact, _line, _pos, _tag = state.tag, _anchor = state.anchor, _result = {}, overridableKeys = {}, keyTag = null, keyNode = null, valueNode = null, atExplicitKey = false, detected = false, ch;
      if (state.anchor !== null) {
        state.anchorMap[state.anchor] = _result;
      }
      ch = state.input.charCodeAt(state.position);
      while (ch !== 0) {
        following = state.input.charCodeAt(state.position + 1);
        _line = state.line;
        _pos = state.position;
        if ((ch === 63 || ch === 58) && is_WS_OR_EOL(following)) {
          if (ch === 63) {
            if (atExplicitKey) {
              storeMappingPair(state, _result, overridableKeys, keyTag, keyNode, null);
              keyTag = keyNode = valueNode = null;
            }
            detected = true;
            atExplicitKey = true;
            allowCompact = true;
          } else if (atExplicitKey) {
            atExplicitKey = false;
            allowCompact = true;
          } else {
            throwError(state, "incomplete explicit mapping pair; a key node is missed; or followed by a non-tabulated empty line");
          }
          state.position += 1;
          ch = following;
        } else if (composeNode(state, flowIndent, CONTEXT_FLOW_OUT, false, true)) {
          if (state.line === _line) {
            ch = state.input.charCodeAt(state.position);
            while (is_WHITE_SPACE(ch)) {
              ch = state.input.charCodeAt(++state.position);
            }
            if (ch === 58) {
              ch = state.input.charCodeAt(++state.position);
              if (!is_WS_OR_EOL(ch)) {
                throwError(state, "a whitespace character is expected after the key-value separator within a block mapping");
              }
              if (atExplicitKey) {
                storeMappingPair(state, _result, overridableKeys, keyTag, keyNode, null);
                keyTag = keyNode = valueNode = null;
              }
              detected = true;
              atExplicitKey = false;
              allowCompact = false;
              keyTag = state.tag;
              keyNode = state.result;
            } else if (detected) {
              throwError(state, "can not read an implicit mapping pair; a colon is missed");
            } else {
              state.tag = _tag;
              state.anchor = _anchor;
              return true;
            }
          } else if (detected) {
            throwError(state, "can not read a block mapping entry; a multiline key may not be an implicit key");
          } else {
            state.tag = _tag;
            state.anchor = _anchor;
            return true;
          }
        } else {
          break;
        }
        if (state.line === _line || state.lineIndent > nodeIndent) {
          if (composeNode(state, nodeIndent, CONTEXT_BLOCK_OUT, true, allowCompact)) {
            if (atExplicitKey) {
              keyNode = state.result;
            } else {
              valueNode = state.result;
            }
          }
          if (!atExplicitKey) {
            storeMappingPair(state, _result, overridableKeys, keyTag, keyNode, valueNode, _line, _pos);
            keyTag = keyNode = valueNode = null;
          }
          skipSeparationSpace(state, true, -1);
          ch = state.input.charCodeAt(state.position);
        }
        if (state.lineIndent > nodeIndent && ch !== 0) {
          throwError(state, "bad indentation of a mapping entry");
        } else if (state.lineIndent < nodeIndent) {
          break;
        }
      }
      if (atExplicitKey) {
        storeMappingPair(state, _result, overridableKeys, keyTag, keyNode, null);
      }
      if (detected) {
        state.tag = _tag;
        state.anchor = _anchor;
        state.kind = "mapping";
        state.result = _result;
      }
      return detected;
    }
    function readTagProperty(state) {
      var _position, isVerbatim = false, isNamed = false, tagHandle, tagName, ch;
      ch = state.input.charCodeAt(state.position);
      if (ch !== 33) return false;
      if (state.tag !== null) {
        throwError(state, "duplication of a tag property");
      }
      ch = state.input.charCodeAt(++state.position);
      if (ch === 60) {
        isVerbatim = true;
        ch = state.input.charCodeAt(++state.position);
      } else if (ch === 33) {
        isNamed = true;
        tagHandle = "!!";
        ch = state.input.charCodeAt(++state.position);
      } else {
        tagHandle = "!";
      }
      _position = state.position;
      if (isVerbatim) {
        do {
          ch = state.input.charCodeAt(++state.position);
        } while (ch !== 0 && ch !== 62);
        if (state.position < state.length) {
          tagName = state.input.slice(_position, state.position);
          ch = state.input.charCodeAt(++state.position);
        } else {
          throwError(state, "unexpected end of the stream within a verbatim tag");
        }
      } else {
        while (ch !== 0 && !is_WS_OR_EOL(ch)) {
          if (ch === 33) {
            if (!isNamed) {
              tagHandle = state.input.slice(_position - 1, state.position + 1);
              if (!PATTERN_TAG_HANDLE.test(tagHandle)) {
                throwError(state, "named tag handle cannot contain such characters");
              }
              isNamed = true;
              _position = state.position + 1;
            } else {
              throwError(state, "tag suffix cannot contain exclamation marks");
            }
          }
          ch = state.input.charCodeAt(++state.position);
        }
        tagName = state.input.slice(_position, state.position);
        if (PATTERN_FLOW_INDICATORS.test(tagName)) {
          throwError(state, "tag suffix cannot contain flow indicator characters");
        }
      }
      if (tagName && !PATTERN_TAG_URI.test(tagName)) {
        throwError(state, "tag name cannot contain such characters: " + tagName);
      }
      if (isVerbatim) {
        state.tag = tagName;
      } else if (_hasOwnProperty.call(state.tagMap, tagHandle)) {
        state.tag = state.tagMap[tagHandle] + tagName;
      } else if (tagHandle === "!") {
        state.tag = "!" + tagName;
      } else if (tagHandle === "!!") {
        state.tag = "tag:yaml.org,2002:" + tagName;
      } else {
        throwError(state, 'undeclared tag handle "' + tagHandle + '"');
      }
      return true;
    }
    function readAnchorProperty(state) {
      var _position, ch;
      ch = state.input.charCodeAt(state.position);
      if (ch !== 38) return false;
      if (state.anchor !== null) {
        throwError(state, "duplication of an anchor property");
      }
      ch = state.input.charCodeAt(++state.position);
      _position = state.position;
      while (ch !== 0 && !is_WS_OR_EOL(ch) && !is_FLOW_INDICATOR(ch)) {
        ch = state.input.charCodeAt(++state.position);
      }
      if (state.position === _position) {
        throwError(state, "name of an anchor node must contain at least one character");
      }
      state.anchor = state.input.slice(_position, state.position);
      return true;
    }
    function readAlias(state) {
      var _position, alias, ch;
      ch = state.input.charCodeAt(state.position);
      if (ch !== 42) return false;
      ch = state.input.charCodeAt(++state.position);
      _position = state.position;
      while (ch !== 0 && !is_WS_OR_EOL(ch) && !is_FLOW_INDICATOR(ch)) {
        ch = state.input.charCodeAt(++state.position);
      }
      if (state.position === _position) {
        throwError(state, "name of an alias node must contain at least one character");
      }
      alias = state.input.slice(_position, state.position);
      if (!_hasOwnProperty.call(state.anchorMap, alias)) {
        throwError(state, 'unidentified alias "' + alias + '"');
      }
      state.result = state.anchorMap[alias];
      skipSeparationSpace(state, true, -1);
      return true;
    }
    function composeNode(state, parentIndent, nodeContext, allowToSeek, allowCompact) {
      var allowBlockStyles, allowBlockScalars, allowBlockCollections, indentStatus = 1, atNewLine = false, hasContent = false, typeIndex, typeQuantity, type, flowIndent, blockIndent;
      if (state.listener !== null) {
        state.listener("open", state);
      }
      state.tag = null;
      state.anchor = null;
      state.kind = null;
      state.result = null;
      allowBlockStyles = allowBlockScalars = allowBlockCollections = CONTEXT_BLOCK_OUT === nodeContext || CONTEXT_BLOCK_IN === nodeContext;
      if (allowToSeek) {
        if (skipSeparationSpace(state, true, -1)) {
          atNewLine = true;
          if (state.lineIndent > parentIndent) {
            indentStatus = 1;
          } else if (state.lineIndent === parentIndent) {
            indentStatus = 0;
          } else if (state.lineIndent < parentIndent) {
            indentStatus = -1;
          }
        }
      }
      if (indentStatus === 1) {
        while (readTagProperty(state) || readAnchorProperty(state)) {
          if (skipSeparationSpace(state, true, -1)) {
            atNewLine = true;
            allowBlockCollections = allowBlockStyles;
            if (state.lineIndent > parentIndent) {
              indentStatus = 1;
            } else if (state.lineIndent === parentIndent) {
              indentStatus = 0;
            } else if (state.lineIndent < parentIndent) {
              indentStatus = -1;
            }
          } else {
            allowBlockCollections = false;
          }
        }
      }
      if (allowBlockCollections) {
        allowBlockCollections = atNewLine || allowCompact;
      }
      if (indentStatus === 1 || CONTEXT_BLOCK_OUT === nodeContext) {
        if (CONTEXT_FLOW_IN === nodeContext || CONTEXT_FLOW_OUT === nodeContext) {
          flowIndent = parentIndent;
        } else {
          flowIndent = parentIndent + 1;
        }
        blockIndent = state.position - state.lineStart;
        if (indentStatus === 1) {
          if (allowBlockCollections && (readBlockSequence(state, blockIndent) || readBlockMapping(state, blockIndent, flowIndent)) || readFlowCollection(state, flowIndent)) {
            hasContent = true;
          } else {
            if (allowBlockScalars && readBlockScalar(state, flowIndent) || readSingleQuotedScalar(state, flowIndent) || readDoubleQuotedScalar(state, flowIndent)) {
              hasContent = true;
            } else if (readAlias(state)) {
              hasContent = true;
              if (state.tag !== null || state.anchor !== null) {
                throwError(state, "alias node should not have any properties");
              }
            } else if (readPlainScalar(state, flowIndent, CONTEXT_FLOW_IN === nodeContext)) {
              hasContent = true;
              if (state.tag === null) {
                state.tag = "?";
              }
            }
            if (state.anchor !== null) {
              state.anchorMap[state.anchor] = state.result;
            }
          }
        } else if (indentStatus === 0) {
          hasContent = allowBlockCollections && readBlockSequence(state, blockIndent);
        }
      }
      if (state.tag !== null && state.tag !== "!") {
        if (state.tag === "?") {
          if (state.result !== null && state.kind !== "scalar") {
            throwError(state, 'unacceptable node kind for !<?> tag; it should be "scalar", not "' + state.kind + '"');
          }
          for (typeIndex = 0, typeQuantity = state.implicitTypes.length; typeIndex < typeQuantity; typeIndex += 1) {
            type = state.implicitTypes[typeIndex];
            if (type.resolve(state.result)) {
              state.result = type.construct(state.result);
              state.tag = type.tag;
              if (state.anchor !== null) {
                state.anchorMap[state.anchor] = state.result;
              }
              break;
            }
          }
        } else if (_hasOwnProperty.call(state.typeMap[state.kind || "fallback"], state.tag)) {
          type = state.typeMap[state.kind || "fallback"][state.tag];
          if (state.result !== null && type.kind !== state.kind) {
            throwError(state, "unacceptable node kind for !<" + state.tag + '> tag; it should be "' + type.kind + '", not "' + state.kind + '"');
          }
          if (!type.resolve(state.result)) {
            throwError(state, "cannot resolve a node with !<" + state.tag + "> explicit tag");
          } else {
            state.result = type.construct(state.result);
            if (state.anchor !== null) {
              state.anchorMap[state.anchor] = state.result;
            }
          }
        } else {
          throwError(state, "unknown tag !<" + state.tag + ">");
        }
      }
      if (state.listener !== null) {
        state.listener("close", state);
      }
      return state.tag !== null || state.anchor !== null || hasContent;
    }
    function readDocument(state) {
      var documentStart = state.position, _position, directiveName, directiveArgs, hasDirectives = false, ch;
      state.version = null;
      state.checkLineBreaks = state.legacy;
      state.tagMap = {};
      state.anchorMap = {};
      while ((ch = state.input.charCodeAt(state.position)) !== 0) {
        skipSeparationSpace(state, true, -1);
        ch = state.input.charCodeAt(state.position);
        if (state.lineIndent > 0 || ch !== 37) {
          break;
        }
        hasDirectives = true;
        ch = state.input.charCodeAt(++state.position);
        _position = state.position;
        while (ch !== 0 && !is_WS_OR_EOL(ch)) {
          ch = state.input.charCodeAt(++state.position);
        }
        directiveName = state.input.slice(_position, state.position);
        directiveArgs = [];
        if (directiveName.length < 1) {
          throwError(state, "directive name must not be less than one character in length");
        }
        while (ch !== 0) {
          while (is_WHITE_SPACE(ch)) {
            ch = state.input.charCodeAt(++state.position);
          }
          if (ch === 35) {
            do {
              ch = state.input.charCodeAt(++state.position);
            } while (ch !== 0 && !is_EOL(ch));
            break;
          }
          if (is_EOL(ch)) break;
          _position = state.position;
          while (ch !== 0 && !is_WS_OR_EOL(ch)) {
            ch = state.input.charCodeAt(++state.position);
          }
          directiveArgs.push(state.input.slice(_position, state.position));
        }
        if (ch !== 0) readLineBreak(state);
        if (_hasOwnProperty.call(directiveHandlers, directiveName)) {
          directiveHandlers[directiveName](state, directiveName, directiveArgs);
        } else {
          throwWarning(state, 'unknown document directive "' + directiveName + '"');
        }
      }
      skipSeparationSpace(state, true, -1);
      if (state.lineIndent === 0 && state.input.charCodeAt(state.position) === 45 && state.input.charCodeAt(state.position + 1) === 45 && state.input.charCodeAt(state.position + 2) === 45) {
        state.position += 3;
        skipSeparationSpace(state, true, -1);
      } else if (hasDirectives) {
        throwError(state, "directives end mark is expected");
      }
      composeNode(state, state.lineIndent - 1, CONTEXT_BLOCK_OUT, false, true);
      skipSeparationSpace(state, true, -1);
      if (state.checkLineBreaks && PATTERN_NON_ASCII_LINE_BREAKS.test(state.input.slice(documentStart, state.position))) {
        throwWarning(state, "non-ASCII line breaks are interpreted as content");
      }
      state.documents.push(state.result);
      if (state.position === state.lineStart && testDocumentSeparator(state)) {
        if (state.input.charCodeAt(state.position) === 46) {
          state.position += 3;
          skipSeparationSpace(state, true, -1);
        }
        return;
      }
      if (state.position < state.length - 1) {
        throwError(state, "end of the stream or a document separator is expected");
      } else {
        return;
      }
    }
    function loadDocuments(input, options) {
      input = String(input);
      options = options || {};
      if (input.length !== 0) {
        if (input.charCodeAt(input.length - 1) !== 10 && input.charCodeAt(input.length - 1) !== 13) {
          input += "\n";
        }
        if (input.charCodeAt(0) === 65279) {
          input = input.slice(1);
        }
      }
      var state = new State(input, options);
      var nullpos = input.indexOf("\0");
      if (nullpos !== -1) {
        state.position = nullpos;
        throwError(state, "null byte is not allowed in input");
      }
      state.input += "\0";
      while (state.input.charCodeAt(state.position) === 32) {
        state.lineIndent += 1;
        state.position += 1;
      }
      while (state.position < state.length - 1) {
        readDocument(state);
      }
      return state.documents;
    }
    function loadAll(input, iterator, options) {
      if (iterator !== null && typeof iterator === "object" && typeof options === "undefined") {
        options = iterator;
        iterator = null;
      }
      var documents = loadDocuments(input, options);
      if (typeof iterator !== "function") {
        return documents;
      }
      for (var index = 0, length = documents.length; index < length; index += 1) {
        iterator(documents[index]);
      }
    }
    function load(input, options) {
      var documents = loadDocuments(input, options);
      if (documents.length === 0) {
        return void 0;
      } else if (documents.length === 1) {
        return documents[0];
      }
      throw new YAMLException("expected a single document in the stream, but found more");
    }
    function safeLoadAll(input, iterator, options) {
      if (typeof iterator === "object" && iterator !== null && typeof options === "undefined") {
        options = iterator;
        iterator = null;
      }
      return loadAll(input, iterator, common.extend({ schema: DEFAULT_SAFE_SCHEMA }, options));
    }
    function safeLoad(input, options) {
      return load(input, common.extend({ schema: DEFAULT_SAFE_SCHEMA }, options));
    }
    module.exports.loadAll = loadAll;
    module.exports.load = load;
    module.exports.safeLoadAll = safeLoadAll;
    module.exports.safeLoad = safeLoad;
  }
});

// node_modules/js-yaml/lib/js-yaml/dumper.js
var require_dumper = __commonJS({
  "node_modules/js-yaml/lib/js-yaml/dumper.js"(exports, module) {
    "use strict";
    var common = require_common();
    var YAMLException = require_exception();
    var DEFAULT_FULL_SCHEMA = require_default_full();
    var DEFAULT_SAFE_SCHEMA = require_default_safe();
    var _toString = Object.prototype.toString;
    var _hasOwnProperty = Object.prototype.hasOwnProperty;
    var CHAR_TAB = 9;
    var CHAR_LINE_FEED = 10;
    var CHAR_CARRIAGE_RETURN = 13;
    var CHAR_SPACE = 32;
    var CHAR_EXCLAMATION = 33;
    var CHAR_DOUBLE_QUOTE = 34;
    var CHAR_SHARP = 35;
    var CHAR_PERCENT = 37;
    var CHAR_AMPERSAND = 38;
    var CHAR_SINGLE_QUOTE = 39;
    var CHAR_ASTERISK = 42;
    var CHAR_COMMA = 44;
    var CHAR_MINUS = 45;
    var CHAR_COLON = 58;
    var CHAR_EQUALS = 61;
    var CHAR_GREATER_THAN = 62;
    var CHAR_QUESTION = 63;
    var CHAR_COMMERCIAL_AT = 64;
    var CHAR_LEFT_SQUARE_BRACKET = 91;
    var CHAR_RIGHT_SQUARE_BRACKET = 93;
    var CHAR_GRAVE_ACCENT = 96;
    var CHAR_LEFT_CURLY_BRACKET = 123;
    var CHAR_VERTICAL_LINE = 124;
    var CHAR_RIGHT_CURLY_BRACKET = 125;
    var ESCAPE_SEQUENCES = {};
    ESCAPE_SEQUENCES[0] = "\\0";
    ESCAPE_SEQUENCES[7] = "\\a";
    ESCAPE_SEQUENCES[8] = "\\b";
    ESCAPE_SEQUENCES[9] = "\\t";
    ESCAPE_SEQUENCES[10] = "\\n";
    ESCAPE_SEQUENCES[11] = "\\v";
    ESCAPE_SEQUENCES[12] = "\\f";
    ESCAPE_SEQUENCES[13] = "\\r";
    ESCAPE_SEQUENCES[27] = "\\e";
    ESCAPE_SEQUENCES[34] = '\\"';
    ESCAPE_SEQUENCES[92] = "\\\\";
    ESCAPE_SEQUENCES[133] = "\\N";
    ESCAPE_SEQUENCES[160] = "\\_";
    ESCAPE_SEQUENCES[8232] = "\\L";
    ESCAPE_SEQUENCES[8233] = "\\P";
    var DEPRECATED_BOOLEANS_SYNTAX = [
      "y",
      "Y",
      "yes",
      "Yes",
      "YES",
      "on",
      "On",
      "ON",
      "n",
      "N",
      "no",
      "No",
      "NO",
      "off",
      "Off",
      "OFF"
    ];
    function compileStyleMap(schema, map) {
      var result, keys, index, length, tag, style, type;
      if (map === null) return {};
      result = {};
      keys = Object.keys(map);
      for (index = 0, length = keys.length; index < length; index += 1) {
        tag = keys[index];
        style = String(map[tag]);
        if (tag.slice(0, 2) === "!!") {
          tag = "tag:yaml.org,2002:" + tag.slice(2);
        }
        type = schema.compiledTypeMap["fallback"][tag];
        if (type && _hasOwnProperty.call(type.styleAliases, style)) {
          style = type.styleAliases[style];
        }
        result[tag] = style;
      }
      return result;
    }
    function encodeHex(character) {
      var string, handle, length;
      string = character.toString(16).toUpperCase();
      if (character <= 255) {
        handle = "x";
        length = 2;
      } else if (character <= 65535) {
        handle = "u";
        length = 4;
      } else if (character <= 4294967295) {
        handle = "U";
        length = 8;
      } else {
        throw new YAMLException("code point within a string may not be greater than 0xFFFFFFFF");
      }
      return "\\" + handle + common.repeat("0", length - string.length) + string;
    }
    function State(options) {
      this.schema = options["schema"] || DEFAULT_FULL_SCHEMA;
      this.indent = Math.max(1, options["indent"] || 2);
      this.noArrayIndent = options["noArrayIndent"] || false;
      this.skipInvalid = options["skipInvalid"] || false;
      this.flowLevel = common.isNothing(options["flowLevel"]) ? -1 : options["flowLevel"];
      this.styleMap = compileStyleMap(this.schema, options["styles"] || null);
      this.sortKeys = options["sortKeys"] || false;
      this.lineWidth = options["lineWidth"] || 80;
      this.noRefs = options["noRefs"] || false;
      this.noCompatMode = options["noCompatMode"] || false;
      this.condenseFlow = options["condenseFlow"] || false;
      this.implicitTypes = this.schema.compiledImplicit;
      this.explicitTypes = this.schema.compiledExplicit;
      this.tag = null;
      this.result = "";
      this.duplicates = [];
      this.usedDuplicates = null;
    }
    function indentString(string, spaces) {
      var ind = common.repeat(" ", spaces), position = 0, next = -1, result = "", line, length = string.length;
      while (position < length) {
        next = string.indexOf("\n", position);
        if (next === -1) {
          line = string.slice(position);
          position = length;
        } else {
          line = string.slice(position, next + 1);
          position = next + 1;
        }
        if (line.length && line !== "\n") result += ind;
        result += line;
      }
      return result;
    }
    function generateNextLine(state, level) {
      return "\n" + common.repeat(" ", state.indent * level);
    }
    function testImplicitResolving(state, str) {
      var index, length, type;
      for (index = 0, length = state.implicitTypes.length; index < length; index += 1) {
        type = state.implicitTypes[index];
        if (type.resolve(str)) {
          return true;
        }
      }
      return false;
    }
    function isWhitespace(c) {
      return c === CHAR_SPACE || c === CHAR_TAB;
    }
    function isPrintable(c) {
      return 32 <= c && c <= 126 || 161 <= c && c <= 55295 && c !== 8232 && c !== 8233 || 57344 <= c && c <= 65533 && c !== 65279 || 65536 <= c && c <= 1114111;
    }
    function isNsChar(c) {
      return isPrintable(c) && !isWhitespace(c) && c !== 65279 && c !== CHAR_CARRIAGE_RETURN && c !== CHAR_LINE_FEED;
    }
    function isPlainSafe(c, prev) {
      return isPrintable(c) && c !== 65279 && c !== CHAR_COMMA && c !== CHAR_LEFT_SQUARE_BRACKET && c !== CHAR_RIGHT_SQUARE_BRACKET && c !== CHAR_LEFT_CURLY_BRACKET && c !== CHAR_RIGHT_CURLY_BRACKET && c !== CHAR_COLON && (c !== CHAR_SHARP || prev && isNsChar(prev));
    }
    function isPlainSafeFirst(c) {
      return isPrintable(c) && c !== 65279 && !isWhitespace(c) && c !== CHAR_MINUS && c !== CHAR_QUESTION && c !== CHAR_COLON && c !== CHAR_COMMA && c !== CHAR_LEFT_SQUARE_BRACKET && c !== CHAR_RIGHT_SQUARE_BRACKET && c !== CHAR_LEFT_CURLY_BRACKET && c !== CHAR_RIGHT_CURLY_BRACKET && c !== CHAR_SHARP && c !== CHAR_AMPERSAND && c !== CHAR_ASTERISK && c !== CHAR_EXCLAMATION && c !== CHAR_VERTICAL_LINE && c !== CHAR_EQUALS && c !== CHAR_GREATER_THAN && c !== CHAR_SINGLE_QUOTE && c !== CHAR_DOUBLE_QUOTE && c !== CHAR_PERCENT && c !== CHAR_COMMERCIAL_AT && c !== CHAR_GRAVE_ACCENT;
    }
    function needIndentIndicator(string) {
      var leadingSpaceRe = /^\n* /;
      return leadingSpaceRe.test(string);
    }
    var STYLE_PLAIN = 1;
    var STYLE_SINGLE = 2;
    var STYLE_LITERAL = 3;
    var STYLE_FOLDED = 4;
    var STYLE_DOUBLE = 5;
    function chooseScalarStyle(string, singleLineOnly, indentPerLevel, lineWidth, testAmbiguousType) {
      var i2;
      var char, prev_char;
      var hasLineBreak = false;
      var hasFoldableLine = false;
      var shouldTrackWidth = lineWidth !== -1;
      var previousLineBreak = -1;
      var plain9 = isPlainSafeFirst(string.charCodeAt(0)) && !isWhitespace(string.charCodeAt(string.length - 1));
      if (singleLineOnly) {
        for (i2 = 0; i2 < string.length; i2++) {
          char = string.charCodeAt(i2);
          if (!isPrintable(char)) {
            return STYLE_DOUBLE;
          }
          prev_char = i2 > 0 ? string.charCodeAt(i2 - 1) : null;
          plain9 = plain9 && isPlainSafe(char, prev_char);
        }
      } else {
        for (i2 = 0; i2 < string.length; i2++) {
          char = string.charCodeAt(i2);
          if (char === CHAR_LINE_FEED) {
            hasLineBreak = true;
            if (shouldTrackWidth) {
              hasFoldableLine = hasFoldableLine || // Foldable line = too long, and not more-indented.
              i2 - previousLineBreak - 1 > lineWidth && string[previousLineBreak + 1] !== " ";
              previousLineBreak = i2;
            }
          } else if (!isPrintable(char)) {
            return STYLE_DOUBLE;
          }
          prev_char = i2 > 0 ? string.charCodeAt(i2 - 1) : null;
          plain9 = plain9 && isPlainSafe(char, prev_char);
        }
        hasFoldableLine = hasFoldableLine || shouldTrackWidth && (i2 - previousLineBreak - 1 > lineWidth && string[previousLineBreak + 1] !== " ");
      }
      if (!hasLineBreak && !hasFoldableLine) {
        return plain9 && !testAmbiguousType(string) ? STYLE_PLAIN : STYLE_SINGLE;
      }
      if (indentPerLevel > 9 && needIndentIndicator(string)) {
        return STYLE_DOUBLE;
      }
      return hasFoldableLine ? STYLE_FOLDED : STYLE_LITERAL;
    }
    function writeScalar(state, string, level, iskey) {
      state.dump = (function() {
        if (string.length === 0) {
          return "''";
        }
        if (!state.noCompatMode && DEPRECATED_BOOLEANS_SYNTAX.indexOf(string) !== -1) {
          return "'" + string + "'";
        }
        var indent = state.indent * Math.max(1, level);
        var lineWidth = state.lineWidth === -1 ? -1 : Math.max(Math.min(state.lineWidth, 40), state.lineWidth - indent);
        var singleLineOnly = iskey || state.flowLevel > -1 && level >= state.flowLevel;
        function testAmbiguity(string2) {
          return testImplicitResolving(state, string2);
        }
        switch (chooseScalarStyle(string, singleLineOnly, state.indent, lineWidth, testAmbiguity)) {
          case STYLE_PLAIN:
            return string;
          case STYLE_SINGLE:
            return "'" + string.replace(/'/g, "''") + "'";
          case STYLE_LITERAL:
            return "|" + blockHeader(string, state.indent) + dropEndingNewline(indentString(string, indent));
          case STYLE_FOLDED:
            return ">" + blockHeader(string, state.indent) + dropEndingNewline(indentString(foldString(string, lineWidth), indent));
          case STYLE_DOUBLE:
            return '"' + escapeString(string, lineWidth) + '"';
          default:
            throw new YAMLException("impossible error: invalid scalar style");
        }
      })();
    }
    function blockHeader(string, indentPerLevel) {
      var indentIndicator = needIndentIndicator(string) ? String(indentPerLevel) : "";
      var clip = string[string.length - 1] === "\n";
      var keep = clip && (string[string.length - 2] === "\n" || string === "\n");
      var chomp = keep ? "+" : clip ? "" : "-";
      return indentIndicator + chomp + "\n";
    }
    function dropEndingNewline(string) {
      return string[string.length - 1] === "\n" ? string.slice(0, -1) : string;
    }
    function foldString(string, width) {
      var lineRe = /(\n+)([^\n]*)/g;
      var result = (function() {
        var nextLF = string.indexOf("\n");
        nextLF = nextLF !== -1 ? nextLF : string.length;
        lineRe.lastIndex = nextLF;
        return foldLine(string.slice(0, nextLF), width);
      })();
      var prevMoreIndented = string[0] === "\n" || string[0] === " ";
      var moreIndented;
      var match;
      while (match = lineRe.exec(string)) {
        var prefix = match[1], line = match[2];
        moreIndented = line[0] === " ";
        result += prefix + (!prevMoreIndented && !moreIndented && line !== "" ? "\n" : "") + foldLine(line, width);
        prevMoreIndented = moreIndented;
      }
      return result;
    }
    function foldLine(line, width) {
      if (line === "" || line[0] === " ") return line;
      var breakRe = / [^ ]/g;
      var match;
      var start = 0, end, curr = 0, next = 0;
      var result = "";
      while (match = breakRe.exec(line)) {
        next = match.index;
        if (next - start > width) {
          end = curr > start ? curr : next;
          result += "\n" + line.slice(start, end);
          start = end + 1;
        }
        curr = next;
      }
      result += "\n";
      if (line.length - start > width && curr > start) {
        result += line.slice(start, curr) + "\n" + line.slice(curr + 1);
      } else {
        result += line.slice(start);
      }
      return result.slice(1);
    }
    function escapeString(string) {
      var result = "";
      var char, nextChar;
      var escapeSeq;
      for (var i2 = 0; i2 < string.length; i2++) {
        char = string.charCodeAt(i2);
        if (char >= 55296 && char <= 56319) {
          nextChar = string.charCodeAt(i2 + 1);
          if (nextChar >= 56320 && nextChar <= 57343) {
            result += encodeHex((char - 55296) * 1024 + nextChar - 56320 + 65536);
            i2++;
            continue;
          }
        }
        escapeSeq = ESCAPE_SEQUENCES[char];
        result += !escapeSeq && isPrintable(char) ? string[i2] : escapeSeq || encodeHex(char);
      }
      return result;
    }
    function writeFlowSequence(state, level, object) {
      var _result = "", _tag = state.tag, index, length;
      for (index = 0, length = object.length; index < length; index += 1) {
        if (writeNode(state, level, object[index], false, false)) {
          if (index !== 0) _result += "," + (!state.condenseFlow ? " " : "");
          _result += state.dump;
        }
      }
      state.tag = _tag;
      state.dump = "[" + _result + "]";
    }
    function writeBlockSequence(state, level, object, compact) {
      var _result = "", _tag = state.tag, index, length;
      for (index = 0, length = object.length; index < length; index += 1) {
        if (writeNode(state, level + 1, object[index], true, true)) {
          if (!compact || index !== 0) {
            _result += generateNextLine(state, level);
          }
          if (state.dump && CHAR_LINE_FEED === state.dump.charCodeAt(0)) {
            _result += "-";
          } else {
            _result += "- ";
          }
          _result += state.dump;
        }
      }
      state.tag = _tag;
      state.dump = _result || "[]";
    }
    function writeFlowMapping(state, level, object) {
      var _result = "", _tag = state.tag, objectKeyList = Object.keys(object), index, length, objectKey, objectValue, pairBuffer;
      for (index = 0, length = objectKeyList.length; index < length; index += 1) {
        pairBuffer = "";
        if (index !== 0) pairBuffer += ", ";
        if (state.condenseFlow) pairBuffer += '"';
        objectKey = objectKeyList[index];
        objectValue = object[objectKey];
        if (!writeNode(state, level, objectKey, false, false)) {
          continue;
        }
        if (state.dump.length > 1024) pairBuffer += "? ";
        pairBuffer += state.dump + (state.condenseFlow ? '"' : "") + ":" + (state.condenseFlow ? "" : " ");
        if (!writeNode(state, level, objectValue, false, false)) {
          continue;
        }
        pairBuffer += state.dump;
        _result += pairBuffer;
      }
      state.tag = _tag;
      state.dump = "{" + _result + "}";
    }
    function writeBlockMapping(state, level, object, compact) {
      var _result = "", _tag = state.tag, objectKeyList = Object.keys(object), index, length, objectKey, objectValue, explicitPair, pairBuffer;
      if (state.sortKeys === true) {
        objectKeyList.sort();
      } else if (typeof state.sortKeys === "function") {
        objectKeyList.sort(state.sortKeys);
      } else if (state.sortKeys) {
        throw new YAMLException("sortKeys must be a boolean or a function");
      }
      for (index = 0, length = objectKeyList.length; index < length; index += 1) {
        pairBuffer = "";
        if (!compact || index !== 0) {
          pairBuffer += generateNextLine(state, level);
        }
        objectKey = objectKeyList[index];
        objectValue = object[objectKey];
        if (!writeNode(state, level + 1, objectKey, true, true, true)) {
          continue;
        }
        explicitPair = state.tag !== null && state.tag !== "?" || state.dump && state.dump.length > 1024;
        if (explicitPair) {
          if (state.dump && CHAR_LINE_FEED === state.dump.charCodeAt(0)) {
            pairBuffer += "?";
          } else {
            pairBuffer += "? ";
          }
        }
        pairBuffer += state.dump;
        if (explicitPair) {
          pairBuffer += generateNextLine(state, level);
        }
        if (!writeNode(state, level + 1, objectValue, true, explicitPair)) {
          continue;
        }
        if (state.dump && CHAR_LINE_FEED === state.dump.charCodeAt(0)) {
          pairBuffer += ":";
        } else {
          pairBuffer += ": ";
        }
        pairBuffer += state.dump;
        _result += pairBuffer;
      }
      state.tag = _tag;
      state.dump = _result || "{}";
    }
    function detectType(state, object, explicit) {
      var _result, typeList, index, length, type, style;
      typeList = explicit ? state.explicitTypes : state.implicitTypes;
      for (index = 0, length = typeList.length; index < length; index += 1) {
        type = typeList[index];
        if ((type.instanceOf || type.predicate) && (!type.instanceOf || typeof object === "object" && object instanceof type.instanceOf) && (!type.predicate || type.predicate(object))) {
          state.tag = explicit ? type.tag : "?";
          if (type.represent) {
            style = state.styleMap[type.tag] || type.defaultStyle;
            if (_toString.call(type.represent) === "[object Function]") {
              _result = type.represent(object, style);
            } else if (_hasOwnProperty.call(type.represent, style)) {
              _result = type.represent[style](object, style);
            } else {
              throw new YAMLException("!<" + type.tag + '> tag resolver accepts not "' + style + '" style');
            }
            state.dump = _result;
          }
          return true;
        }
      }
      return false;
    }
    function writeNode(state, level, object, block2, compact, iskey) {
      state.tag = null;
      state.dump = object;
      if (!detectType(state, object, false)) {
        detectType(state, object, true);
      }
      var type = _toString.call(state.dump);
      if (block2) {
        block2 = state.flowLevel < 0 || state.flowLevel > level;
      }
      var objectOrArray = type === "[object Object]" || type === "[object Array]", duplicateIndex, duplicate;
      if (objectOrArray) {
        duplicateIndex = state.duplicates.indexOf(object);
        duplicate = duplicateIndex !== -1;
      }
      if (state.tag !== null && state.tag !== "?" || duplicate || state.indent !== 2 && level > 0) {
        compact = false;
      }
      if (duplicate && state.usedDuplicates[duplicateIndex]) {
        state.dump = "*ref_" + duplicateIndex;
      } else {
        if (objectOrArray && duplicate && !state.usedDuplicates[duplicateIndex]) {
          state.usedDuplicates[duplicateIndex] = true;
        }
        if (type === "[object Object]") {
          if (block2 && Object.keys(state.dump).length !== 0) {
            writeBlockMapping(state, level, state.dump, compact);
            if (duplicate) {
              state.dump = "&ref_" + duplicateIndex + state.dump;
            }
          } else {
            writeFlowMapping(state, level, state.dump);
            if (duplicate) {
              state.dump = "&ref_" + duplicateIndex + " " + state.dump;
            }
          }
        } else if (type === "[object Array]") {
          var arrayLevel = state.noArrayIndent && level > 0 ? level - 1 : level;
          if (block2 && state.dump.length !== 0) {
            writeBlockSequence(state, arrayLevel, state.dump, compact);
            if (duplicate) {
              state.dump = "&ref_" + duplicateIndex + state.dump;
            }
          } else {
            writeFlowSequence(state, arrayLevel, state.dump);
            if (duplicate) {
              state.dump = "&ref_" + duplicateIndex + " " + state.dump;
            }
          }
        } else if (type === "[object String]") {
          if (state.tag !== "?") {
            writeScalar(state, state.dump, level, iskey);
          }
        } else {
          if (state.skipInvalid) return false;
          throw new YAMLException("unacceptable kind of an object to dump " + type);
        }
        if (state.tag !== null && state.tag !== "?") {
          state.dump = "!<" + state.tag + "> " + state.dump;
        }
      }
      return true;
    }
    function getDuplicateReferences(object, state) {
      var objects = [], duplicatesIndexes = [], index, length;
      inspectNode(object, objects, duplicatesIndexes);
      for (index = 0, length = duplicatesIndexes.length; index < length; index += 1) {
        state.duplicates.push(objects[duplicatesIndexes[index]]);
      }
      state.usedDuplicates = new Array(length);
    }
    function inspectNode(object, objects, duplicatesIndexes) {
      var objectKeyList, index, length;
      if (object !== null && typeof object === "object") {
        index = objects.indexOf(object);
        if (index !== -1) {
          if (duplicatesIndexes.indexOf(index) === -1) {
            duplicatesIndexes.push(index);
          }
        } else {
          objects.push(object);
          if (Array.isArray(object)) {
            for (index = 0, length = object.length; index < length; index += 1) {
              inspectNode(object[index], objects, duplicatesIndexes);
            }
          } else {
            objectKeyList = Object.keys(object);
            for (index = 0, length = objectKeyList.length; index < length; index += 1) {
              inspectNode(object[objectKeyList[index]], objects, duplicatesIndexes);
            }
          }
        }
      }
    }
    function dump(input, options) {
      options = options || {};
      var state = new State(options);
      if (!state.noRefs) getDuplicateReferences(input, state);
      if (writeNode(state, 0, input, true, true)) return state.dump + "\n";
      return "";
    }
    function safeDump(input, options) {
      return dump(input, common.extend({ schema: DEFAULT_SAFE_SCHEMA }, options));
    }
    module.exports.dump = dump;
    module.exports.safeDump = safeDump;
  }
});

// node_modules/js-yaml/lib/js-yaml.js
var require_js_yaml = __commonJS({
  "node_modules/js-yaml/lib/js-yaml.js"(exports, module) {
    "use strict";
    var loader = require_loader();
    var dumper = require_dumper();
    function deprecated(name) {
      return function() {
        throw new Error("Function " + name + " is deprecated and cannot be used.");
      };
    }
    module.exports.Type = require_type();
    module.exports.Schema = require_schema();
    module.exports.FAILSAFE_SCHEMA = require_failsafe();
    module.exports.JSON_SCHEMA = require_json();
    module.exports.CORE_SCHEMA = require_core();
    module.exports.DEFAULT_SAFE_SCHEMA = require_default_safe();
    module.exports.DEFAULT_FULL_SCHEMA = require_default_full();
    module.exports.load = loader.load;
    module.exports.loadAll = loader.loadAll;
    module.exports.safeLoad = loader.safeLoad;
    module.exports.safeLoadAll = loader.safeLoadAll;
    module.exports.dump = dumper.dump;
    module.exports.safeDump = dumper.safeDump;
    module.exports.YAMLException = require_exception();
    module.exports.MINIMAL_SCHEMA = require_failsafe();
    module.exports.SAFE_SCHEMA = require_default_safe();
    module.exports.DEFAULT_SCHEMA = require_default_full();
    module.exports.scan = deprecated("scan");
    module.exports.parse = deprecated("parse");
    module.exports.compose = deprecated("compose");
    module.exports.addConstructor = deprecated("addConstructor");
  }
});

// node_modules/js-yaml/index.js
var require_js_yaml2 = __commonJS({
  "node_modules/js-yaml/index.js"(exports, module) {
    "use strict";
    var yaml2 = require_js_yaml();
    module.exports = yaml2;
  }
});

// src/conformance.ts
import { resolve as resolve4 } from "node:path";

// src/internal/conformance/report.ts
function recordUnproven(list3, entry) {
  if (list3.some((item) => item.id === entry.id && item.path === entry.path && item.reason === entry.reason)) return;
  list3.push(entry);
}
function finding(id, level, message, options = {}) {
  return {
    id,
    level,
    message,
    ...options.path === void 0 ? {} : { path: options.path },
    ...options.fix === void 0 ? {} : { fix: options.fix }
  };
}
var error = (id, message, options = {}) => finding(id, "error", message, options);
var warning = (id, message, options = {}) => finding(id, "warning", message, options);
function isOk(findings) {
  return findings.every((entry) => entry.level !== "error");
}

// src/internal/conformance/accounts.ts
var CURSOR_CODES = ["CURSOR_INVALID", "ACCOUNT_MISMATCH"];
var OWNER_SWAP_CODES = ["ACCOUNT_MISMATCH", "CURSOR_INVALID"];
var hasDeclaredMethod = (manifest, method) => typeof method === "string" && method !== "" && Object.hasOwn(manifest.methods, method);
var nonEmptyOwner = (value) => typeof value === "string" && value.trim().length > 0;
function accountFindings(manifest, recorded, options = {}) {
  const findings = [];
  const name = manifest.plugin.name;
  const aliases = recorded?.aliases ?? [];
  const cursorBearing = manifest.sources.some((source) => source.kind === "events");
  if (manifest.accounts === void 0) {
    if (aliases.length > 0) {
      findings.push(error("accounts.undeclared", `the fixture records the accounts ${aliases.join(", ")}, and capabilities declares no accounts`, { path: "capabilities.accounts", fix: "Remove the accounts block, or declare how they are held." }));
    }
    for (const [method, item] of Object.entries(manifest.methods)) {
      if (methodAccounts(item) !== "optional") continue;
      findings.push(warning("accounts.undeclared", `${method} takes an account, and the plugin declares no accounts`, { path: `capabilities.methods.${method}.accounts`, fix: "Declare accounts, or set the method's accounts to none." }));
    }
    return findings;
  }
  if (recorded === void 0) {
    findings.push(
      options.record === true ? warning("accounts.recorded", `${name} declares accounts and records no two-account behaviour yet`, { path: "fixtures/conformance.json" }) : error("accounts.recorded", `${name} declares accounts and records no two-account behaviour`, {
        path: "fixtures/conformance.json",
        fix: cursorBearing ? "Record two aliases with ACCOUNT_REQUIRED, ACCOUNT_UNKNOWN and a cursor that another account may not use." : "Record two aliases with ACCOUNT_REQUIRED and ACCOUNT_UNKNOWN."
      })
    );
    return findings;
  }
  if (aliases.length < 2) {
    findings.push(error("accounts.aliases", `${name} declares accounts and the fixture records ${aliases.length === 0 ? "none" : `one alias (${aliases[0]})`}: several accounts are the contract's promise`, { path: "fixtures/conformance.json", fix: "Record at least two aliases, such as work and personal." }));
  }
  const seen = /* @__PURE__ */ new Set();
  for (const alias of aliases) {
    const problem = aliasProblem(alias, `the alias "${String(alias)}"`);
    if (problem !== void 0) findings.push(error("accounts.aliases", problem, { path: "fixtures/conformance.json" }));
    if (seen.has(alias)) findings.push(error("accounts.aliases", `the fixture records the alias ${alias} twice`, { path: "fixtures/conformance.json" }));
    seen.add(alias);
    const server = serverOf(name, alias, aliases);
    if (!server.ok) findings.push(error("accounts.names", `${alias} derives no integration or MCP server name: ${server.problems.join("; ")}`, { path: "fixtures/conformance.json" }));
  }
  if (manifest.accounts.via === "local" && aliases.length > 1) {
    findings.push(error("accounts.local", `${name} holds accounts as the machine's identity, and the fixture records ${aliases.length} aliases: a local plugin has one account`, { path: "capabilities.accounts.via" }));
  }
  const required = recorded.required;
  if (required === void 0) {
    findings.push(error("accounts.required", "the fixture records no ACCOUNT_REQUIRED case: with two aliases and no account, a call is refused", { path: "fixtures/conformance.json" }));
  } else {
    if (required.code !== "ACCOUNT_REQUIRED") findings.push(error("accounts.required", `the required-account case answers ${String(required.code)}, not ACCOUNT_REQUIRED`, { path: "fixtures/conformance.json" }));
    const method = typeof required.method === "string" ? required.method : "";
    if (method === "" || manifest.methods[method] === void 0) findings.push(error("accounts.required", `the required-account case names ${String(required.method)}, which is not a declared method`, { path: "fixtures/conformance.json" }));
    else if (methodAccounts(manifest.methods[method]) !== "optional") findings.push(error("accounts.required", `${method} does not take an account, so it cannot ask for one`, { path: `capabilities.methods.${method}.accounts` }));
  }
  const unknown = recorded.unknown;
  if (unknown === void 0) {
    findings.push(error("accounts.unknown", "the fixture records no ACCOUNT_UNKNOWN case: an alias the plugin does not serve is refused", { path: "fixtures/conformance.json" }));
  } else {
    if (unknown.code !== "ACCOUNT_UNKNOWN") findings.push(error("accounts.unknown", `the unknown-account case answers ${String(unknown.code)}, not ACCOUNT_UNKNOWN`, { path: "fixtures/conformance.json" }));
    if (typeof unknown.account !== "string" || isAlias(unknown.account) === false) findings.push(error("accounts.unknown", `the unknown-account case names ${String(unknown.account)}, which is not an alias`, { path: "fixtures/conformance.json" }));
    else if (aliases.includes(unknown.account)) findings.push(error("accounts.unknown", `the unknown-account case names ${unknown.account}, and the fixture records it as an alias`, { path: "fixtures/conformance.json" }));
    const method = typeof unknown.method === "string" ? unknown.method : "";
    if (method === "" || manifest.methods[method] === void 0) findings.push(error("accounts.unknown", `the unknown-account case names ${String(unknown.method)}, which is not a declared method`, { path: "fixtures/conformance.json" }));
  }
  const cursors = recorded.cursors ?? [];
  if (cursorBearing && cursors.length === 0) {
    findings.push(error("accounts.cursors", "the fixture records no cursor another account may not use: a cursor is bound to its account", { path: "fixtures/conformance.json", fix: "Record one page under two aliases, and the CURSOR_INVALID refusal for the other." }));
  }
  for (const [index, cursor] of cursors.entries()) {
    const at2 = `cursors[${index}]`;
    if (typeof cursor.account !== "string" || !aliases.includes(cursor.account)) findings.push(error("accounts.cursors", `${at2} names ${String(cursor.account)}, which is not a recorded alias`, { path: "fixtures/conformance.json" }));
    if (typeof cursor.other !== "string" || !aliases.includes(cursor.other)) findings.push(error("accounts.cursors", `${at2} reads under ${String(cursor.other)}, which is not a recorded alias`, { path: "fixtures/conformance.json" }));
    if (cursor.account === cursor.other) findings.push(error("accounts.cursors", `${at2} reads under the same account that issued the cursor`, { path: "fixtures/conformance.json" }));
    if (!CURSOR_CODES.includes(cursor.code)) findings.push(error("accounts.cursors", `${at2} answers ${String(cursor.code)}, not ${CURSOR_CODES.join(" or ")}`, { path: "fixtures/conformance.json" }));
    if (!hasDeclaredMethod(manifest, cursor.method)) findings.push(error("accounts.cursors", `${at2} names ${String(cursor.method)}, which is not a declared method`, { path: "fixtures/conformance.json" }));
  }
  if (manifest.accounts.via !== "local") {
    const ownerSwap = recorded.ownerSwap;
    if (ownerSwap === void 0) {
      findings.push(
        warning("accounts.ownerSwap", `${name} records no owner-swap refusal case yet`, {
          path: "fixtures/conformance.json",
          fix: `Record ownerSwap with method, account, previousOwner, nextOwner and code (${OWNER_SWAP_CODES.join(" or ")}).`
        })
      );
    } else if (typeof ownerSwap !== "object" || ownerSwap === null || Array.isArray(ownerSwap)) {
      findings.push(error("accounts.ownerSwap", "ownerSwap must be an object describing the owner-swap refusal", { path: "fixtures/conformance.json" }));
    } else {
      if (!hasDeclaredMethod(manifest, ownerSwap.method)) {
        findings.push(error("accounts.ownerSwap", `ownerSwap names ${String(ownerSwap.method)}, which is not a declared method`, { path: "fixtures/conformance.json" }));
      }
      if (typeof ownerSwap.account !== "string" || !isAlias(ownerSwap.account)) {
        findings.push(error("accounts.ownerSwap", `ownerSwap names ${String(ownerSwap.account)}, which is not an alias`, { path: "fixtures/conformance.json" }));
      } else if (!aliases.includes(ownerSwap.account)) {
        findings.push(error("accounts.ownerSwap", `ownerSwap names ${ownerSwap.account}, which is not a recorded alias`, { path: "fixtures/conformance.json" }));
      }
      const hasPrev = nonEmptyOwner(ownerSwap.previousOwner);
      const hasNext = nonEmptyOwner(ownerSwap.nextOwner);
      if (!hasPrev) findings.push(error("accounts.ownerSwap", "ownerSwap.previousOwner must be a non-empty string", { path: "fixtures/conformance.json" }));
      if (!hasNext) findings.push(error("accounts.ownerSwap", "ownerSwap.nextOwner must be a non-empty string", { path: "fixtures/conformance.json" }));
      if (hasPrev && hasNext && ownerSwap.previousOwner === ownerSwap.nextOwner) {
        findings.push(error("accounts.ownerSwap", "ownerSwap names the same previousOwner and nextOwner", { path: "fixtures/conformance.json" }));
      }
      if (!OWNER_SWAP_CODES.includes(ownerSwap.code)) {
        findings.push(error("accounts.ownerSwap", `ownerSwap answers ${String(ownerSwap.code)}, not ${OWNER_SWAP_CODES.join(" or ")}`, { path: "fixtures/conformance.json" }));
      }
    }
    const isolation = recorded.isolation;
    if (isolation === void 0) {
      findings.push(
        warning("accounts.isolation", `${name} records no cross-account isolation case yet`, {
          path: "fixtures/conformance.json",
          fix: "Record isolation with method, two distinct recorded aliases (first, second) and isolated: true."
        })
      );
    } else if (typeof isolation !== "object" || isolation === null || Array.isArray(isolation)) {
      findings.push(error("accounts.isolation", "isolation must be an object describing the cross-account isolation check", { path: "fixtures/conformance.json" }));
    } else {
      if (!hasDeclaredMethod(manifest, isolation.method)) {
        findings.push(error("accounts.isolation", `isolation names ${String(isolation.method)}, which is not a declared method`, { path: "fixtures/conformance.json" }));
      }
      if (typeof isolation.first !== "string" || !isAlias(isolation.first)) {
        findings.push(error("accounts.isolation", `isolation.first names ${String(isolation.first)}, which is not an alias`, { path: "fixtures/conformance.json" }));
      } else if (!aliases.includes(isolation.first)) {
        findings.push(error("accounts.isolation", `isolation.first names ${isolation.first}, which is not a recorded alias`, { path: "fixtures/conformance.json" }));
      }
      if (typeof isolation.second !== "string" || !isAlias(isolation.second)) {
        findings.push(error("accounts.isolation", `isolation.second names ${String(isolation.second)}, which is not an alias`, { path: "fixtures/conformance.json" }));
      } else if (!aliases.includes(isolation.second)) {
        findings.push(error("accounts.isolation", `isolation.second names ${isolation.second}, which is not a recorded alias`, { path: "fixtures/conformance.json" }));
      }
      if (typeof isolation.first === "string" && isolation.first === isolation.second) {
        findings.push(error("accounts.isolation", "isolation names the same alias for first and second", { path: "fixtures/conformance.json" }));
      }
      if (isolation.isolated !== true) {
        findings.push(error("accounts.isolation", "isolation.isolated must be true to prove both accounts stayed isolated", { path: "fixtures/conformance.json" }));
      }
    }
  }
  return findings;
}

// src/internal/conformance/actions.ts
var plain = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
var PREVIEW_KEYS = ["output", "reaches", "changes", "cost", "trust"];
var UNDO_KEYS = ["action", "observer", "input", "before", "after", "restored"];
function evidence(value) {
  if (value === null || value === void 0) return void 0;
  if (typeof value === "string") {
    if (value.trim().length === 0) return void 0;
  } else if (typeof value === "number") {
    if (!Number.isFinite(value)) return void 0;
  } else if (typeof value === "boolean") {
  } else if (Array.isArray(value)) {
    if (value.length === 0) return void 0;
  } else if (plain(value)) {
    if (Object.keys(value).length === 0) return void 0;
  } else return void 0;
  try {
    return canonicalJson(value);
  } catch {
    return void 0;
  }
}
function undoProofFindings(manifest, action, proof) {
  const findings = [];
  const path = "fixtures/conformance.json";
  const fail = (message, fix) => {
    findings.push(error("actions.undo", message, { path, ...fix === void 0 ? {} : { fix } }));
  };
  if (!plain(proof)) {
    fail(`${action.id}'s undo proof is not an object`, `Record { "action", "observer", "before", "after", "restored" } for ${action.id}.`);
    return findings;
  }
  const record = proof;
  for (const key of Object.keys(record)) {
    if (!UNDO_KEYS.includes(key)) fail(`${action.id}'s undo proof carries ${key}, which is not one of ${UNDO_KEYS.join(", ")}`);
  }
  const declaredUndo = action.undo;
  if (typeof declaredUndo !== "string" || !manifest.actions.some((other) => other.id === declaredUndo)) {
    fail(`${action.id} declares no declared undo action to bind its proof to`, `Declare undo as another action id on ${action.id}.`);
  } else if (record["action"] !== declaredUndo) {
    fail(
      `${action.id}'s undo proof names ${typeof record["action"] === "string" ? `"${record["action"]}"` : "no action"}, and its declared undo action is "${declaredUndo}"`,
      `Record the proof against ${declaredUndo}, the action's declared undo action.`
    );
  } else if (declaredUndo === action.id) {
    fail(`${action.id}'s undo proof names itself, not another action`, `Declare a separate undo action for ${action.id}.`);
  }
  const observer = record["observer"];
  if (typeof observer !== "string" || observer.length === 0) {
    fail(`${action.id}'s undo proof names no observer read method`, "Name a declared read method that observed the state independently.");
  } else {
    const undoAction = typeof declaredUndo === "string" ? manifest.actions.find((other) => other.id === declaredUndo) : void 0;
    const excluded = new Set(
      [action.preview, action.commit, undoAction?.preview, undoAction?.commit].filter((name) => typeof name === "string")
    );
    const method = Object.hasOwn(manifest.methods, observer) ? manifest.methods[observer] : void 0;
    if (observer.startsWith("mcp:") || method === void 0) {
      fail(`${action.id}'s undo proof observer "${observer}" is not a declared callable read method`, "Name an own declared method that observes the restored state through a read.");
    } else if (method.class !== "read" || method.plans === true || method.commits !== void 0) {
      fail(`${action.id}'s undo proof observer "${observer}" is not a plain read method`, "Use a read method with no plan and no commit for the independent observation.");
    } else if (excluded.has(observer)) {
      fail(`${action.id}'s undo proof observer "${observer}" is one of the action's own methods, not an independent observation`, "Observe the state through a separate declared read method.");
    }
  }
  if (record["input"] !== void 0 && !plain(record["input"])) {
    fail(`${action.id}'s undo proof input must be an object when present`, "Pass the observer's input as an object, or omit it.");
  }
  const observations = /* @__PURE__ */ new Map();
  for (const field of ["before", "after", "restored"]) {
    if (!Object.hasOwn(record, field)) {
      fail(`${action.id}'s undo proof has no ${field} observation`, "Record non-empty JSON evidence observed before the action, after the action and after its declared undo action.");
      continue;
    }
    const text = evidence(record[field]);
    if (text === void 0) fail(`${action.id}'s undo proof ${field} observation is not non-empty JSON evidence`, "Record the state the observer actually answered; empty or absent values prove nothing.");
    else observations.set(field, text);
  }
  if (observations.size === 3) {
    const before = observations.get("before");
    const after = observations.get("after");
    const restored = observations.get("restored");
    if (after === before) fail(`${action.id}'s undo proof observed no change after the action commit: after equals before`, "Observe the committed change before testing the undo action.");
    if (restored !== before) fail(`${action.id}'s undo proof observations after the undo action do not equal the state before the action`, "Run the exact declared undo action and observe the restored state independently.");
  }
  return findings;
}
function actionFindings(manifest, recorded, options = {}) {
  const findings = [];
  const byId = new Map((recorded ?? []).map((entry) => [entry.id, entry]));
  for (const entry of recorded ?? []) {
    if (manifest.actions.some((action) => action.id === entry.id)) continue;
    findings.push(error("actions.declared", `the fixture records the action ${entry.id}, which capabilities.actions does not declare`, { path: "fixtures/conformance.json" }));
  }
  for (const action of manifest.actions) {
    const recording = byId.get(action.id);
    if (action.reversible) {
      if (recording?.undo === void 0) {
        findings.push(
          options.record === true ? warning("actions.recorded", `${action.id} records no undo proof yet`, { path: "fixtures/conformance.json" }) : error("actions.undo", `${action.id} is reversible and records no undo proof of its declared undo action ${action.undo ?? "(none)"}`, {
            path: "fixtures/conformance.json",
            fix: "Record the action and its declared undo action with an independent before, after and restored observation."
          })
        );
      } else {
        findings.push(...undoProofFindings(manifest, action, recording.undo));
      }
    } else if (recording?.undo !== void 0) {
      findings.push(error("actions.undo", `${action.id} records an undo proof and is not reversible`, { path: "fixtures/conformance.json" }));
    }
    if (action.effects.includes("local")) continue;
    if (recording?.preview?.answer === void 0) {
      findings.push(
        options.record === true ? warning("actions.recorded", `${action.id} records no preview yet`, { path: "fixtures/conformance.json" }) : error("actions.recorded", `${action.id} records no preview, so nothing shows what its preview answers`, {
          path: "fixtures/conformance.json",
          fix: "Record the preview and the commit with plugin-kit record."
        })
      );
      continue;
    }
    const answer = recording.preview.answer;
    if (!plain(answer)) {
      findings.push(error("actions.preview", `${action.id}'s preview answer is not an object`, { path: "fixtures/conformance.json" }));
      continue;
    }
    for (const key of Object.keys(answer)) if (!PREVIEW_KEYS.includes(key)) findings.push(error("actions.preview", `${action.id}'s preview carries ${key}, which \xA78 does not define`, { path: "fixtures/conformance.json" }));
    if (!Object.hasOwn(answer, "output")) findings.push(error("actions.preview", `${action.id}'s preview carries no output`, { path: "fixtures/conformance.json" }));
    if (answer["trust"] !== "untrusted") findings.push(error("actions.preview", `${action.id}'s preview trust must be "untrusted"`, { path: "fixtures/conformance.json" }));
    if (recording.commit?.answer === void 0) {
      findings.push(
        options.record === true ? warning("actions.recorded", `${action.id} records no commit yet`, { path: "fixtures/conformance.json" }) : error("actions.recorded", `${action.id} records no commit, so the confirm-then-commit flow is not proven`, { path: "fixtures/conformance.json" })
      );
    }
  }
  return findings;
}

// src/internal/conformance/public-suffix-list.ts
var RULES = `ac
com.ac
edu.ac
gov.ac
mil.ac
net.ac
org.ac
ad
ae
ac.ae
co.ae
gov.ae
mil.ae
net.ae
org.ae
sch.ae
aero
airline.aero
airport.aero
accident-investigation.aero
accident-prevention.aero
aerobatic.aero
aeroclub.aero
aerodrome.aero
agents.aero
air-surveillance.aero
air-traffic-control.aero
aircraft.aero
airtraffic.aero
ambulance.aero
association.aero
author.aero
ballooning.aero
broker.aero
caa.aero
cargo.aero
catering.aero
certification.aero
championship.aero
charter.aero
civilaviation.aero
club.aero
conference.aero
consultant.aero
consulting.aero
control.aero
council.aero
crew.aero
design.aero
dgca.aero
educator.aero
emergency.aero
engine.aero
engineer.aero
entertainment.aero
equipment.aero
exchange.aero
express.aero
federation.aero
flight.aero
freight.aero
fuel.aero
gliding.aero
government.aero
groundhandling.aero
group.aero
hanggliding.aero
homebuilt.aero
insurance.aero
journal.aero
journalist.aero
leasing.aero
logistics.aero
magazine.aero
maintenance.aero
marketplace.aero
media.aero
microlight.aero
modelling.aero
navigation.aero
parachuting.aero
paragliding.aero
passenger-association.aero
pilot.aero
press.aero
production.aero
recreation.aero
repbody.aero
res.aero
research.aero
rotorcraft.aero
safety.aero
scientist.aero
services.aero
show.aero
skydiving.aero
software.aero
student.aero
taxi.aero
trader.aero
trading.aero
trainer.aero
union.aero
workinggroup.aero
works.aero
af
com.af
edu.af
gov.af
net.af
org.af
ag
co.ag
com.ag
net.ag
nom.ag
org.ag
ai
com.ai
net.ai
off.ai
org.ai
al
com.al
edu.al
gov.al
mil.al
net.al
org.al
am
co.am
com.am
commune.am
net.am
org.am
ao
co.ao
ed.ao
edu.ao
gov.ao
gv.ao
it.ao
og.ao
org.ao
pb.ao
aq
ar
bet.ar
com.ar
coop.ar
edu.ar
gob.ar
gov.ar
int.ar
mil.ar
musica.ar
mutual.ar
net.ar
org.ar
seg.ar
senasa.ar
tur.ar
arpa
e164.arpa
home.arpa
in-addr.arpa
ip6.arpa
iris.arpa
uri.arpa
urn.arpa
as
gov.as
asia
at
ac.at
sth.ac.at
co.at
gv.at
or.at
au
asn.au
com.au
edu.au
gov.au
id.au
net.au
org.au
conf.au
oz.au
act.au
nsw.au
nt.au
qld.au
sa.au
tas.au
vic.au
wa.au
act.edu.au
catholic.edu.au
nsw.edu.au
nt.edu.au
qld.edu.au
sa.edu.au
tas.edu.au
vic.edu.au
wa.edu.au
qld.gov.au
sa.gov.au
tas.gov.au
vic.gov.au
wa.gov.au
aw
com.aw
ax
az
biz.az
co.az
com.az
edu.az
gov.az
info.az
int.az
mil.az
name.az
net.az
org.az
pp.az
pro.az
ba
com.ba
edu.ba
gov.ba
mil.ba
net.ba
org.ba
bb
biz.bb
co.bb
com.bb
edu.bb
gov.bb
info.bb
net.bb
org.bb
store.bb
tv.bb
bd
ac.bd
ai.bd
co.bd
com.bd
edu.bd
gov.bd
id.bd
info.bd
it.bd
mil.bd
net.bd
org.bd
sch.bd
tv.bd
be
ac.be
bf
gov.bf
bg
0.bg
1.bg
2.bg
3.bg
4.bg
5.bg
6.bg
7.bg
8.bg
9.bg
a.bg
b.bg
c.bg
d.bg
e.bg
f.bg
g.bg
h.bg
i.bg
j.bg
k.bg
l.bg
m.bg
n.bg
o.bg
p.bg
q.bg
r.bg
s.bg
t.bg
u.bg
v.bg
w.bg
x.bg
y.bg
z.bg
bh
com.bh
edu.bh
gov.bh
net.bh
org.bh
bi
co.bi
com.bi
edu.bi
or.bi
org.bi
biz
bj
africa.bj
agro.bj
architectes.bj
assur.bj
avocats.bj
co.bj
com.bj
eco.bj
econo.bj
edu.bj
info.bj
loisirs.bj
money.bj
net.bj
org.bj
ote.bj
restaurant.bj
resto.bj
tourism.bj
univ.bj
bm
com.bm
edu.bm
gov.bm
net.bm
org.bm
bn
com.bn
edu.bn
gov.bn
net.bn
org.bn
bo
com.bo
edu.bo
gob.bo
int.bo
mil.bo
net.bo
org.bo
tv.bo
web.bo
academia.bo
agro.bo
arte.bo
blog.bo
bolivia.bo
ciencia.bo
cooperativa.bo
democracia.bo
deporte.bo
ecologia.bo
economia.bo
empresa.bo
ia.bo
indigena.bo
industria.bo
info.bo
medicina.bo
movimiento.bo
musica.bo
natural.bo
nombre.bo
noticias.bo
patria.bo
plurinacional.bo
politica.bo
profesional.bo
pueblo.bo
revista.bo
salud.bo
tecnologia.bo
tksat.bo
transporte.bo
wiki.bo
br
9guacu.br
abc.br
adm.br
adv.br
agr.br
aju.br
am.br
anani.br
aparecida.br
api.br
app.br
arq.br
art.br
ato.br
b.br
barueri.br
belem.br
bet.br
bhz.br
bib.br
bio.br
blog.br
bmd.br
boavista.br
bsb.br
campinagrande.br
campinas.br
caxias.br
cim.br
cng.br
cnt.br
com.br
contagem.br
coop.br
coz.br
cri.br
cuiaba.br
curitiba.br
def.br
des.br
det.br
dev.br
ecn.br
eco.br
edu.br
emp.br
enf.br
eng.br
esp.br
etc.br
eti.br
far.br
feira.br
flog.br
floripa.br
fm.br
fnd.br
fortal.br
fot.br
foz.br
fst.br
g12.br
geo.br
ggf.br
goiania.br
gov.br
ac.gov.br
al.gov.br
am.gov.br
ap.gov.br
ba.gov.br
ce.gov.br
df.gov.br
es.gov.br
go.gov.br
ma.gov.br
mg.gov.br
ms.gov.br
mt.gov.br
pa.gov.br
pb.gov.br
pe.gov.br
pi.gov.br
pr.gov.br
rj.gov.br
rn.gov.br
ro.gov.br
rr.gov.br
rs.gov.br
sc.gov.br
se.gov.br
sp.gov.br
to.gov.br
gru.br
ia.br
imb.br
ind.br
inf.br
jab.br
jampa.br
jdf.br
joinville.br
jor.br
jus.br
leg.br
leilao.br
lel.br
log.br
londrina.br
macapa.br
maceio.br
manaus.br
maringa.br
mat.br
med.br
mil.br
morena.br
mp.br
mus.br
natal.br
net.br
niteroi.br
*.nom.br
not.br
ntr.br
odo.br
ong.br
org.br
osasco.br
palmas.br
poa.br
ppg.br
pro.br
psc.br
psi.br
pvh.br
qsl.br
radio.br
rec.br
recife.br
rep.br
ribeirao.br
rio.br
riobranco.br
riopreto.br
salvador.br
sampa.br
santamaria.br
santoandre.br
saobernardo.br
saogonca.br
seg.br
sjc.br
slg.br
slz.br
social.br
sorocaba.br
srv.br
taxi.br
tc.br
tec.br
teo.br
the.br
tmp.br
trd.br
tur.br
tv.br
udi.br
vet.br
vix.br
vlog.br
wiki.br
xyz.br
zlg.br
bs
com.bs
edu.bs
gov.bs
net.bs
org.bs
bt
com.bt
edu.bt
gov.bt
net.bt
org.bt
bv
bw
ac.bw
co.bw
gov.bw
net.bw
org.bw
by
gov.by
mil.by
com.by
of.by
bz
co.bz
com.bz
edu.bz
gov.bz
net.bz
org.bz
ca
ab.ca
bc.ca
mb.ca
nb.ca
nf.ca
nl.ca
ns.ca
nt.ca
nu.ca
on.ca
pe.ca
qc.ca
sk.ca
yk.ca
gc.ca
cat
cc
cd
gov.cd
cf
cg
ch
ci
ac.ci
a\xE9roport.ci
asso.ci
co.ci
com.ci
ed.ci
edu.ci
go.ci
gouv.ci
int.ci
net.ci
or.ci
org.ci
*.ck
!www.ck
cl
co.cl
gob.cl
gov.cl
mil.cl
cm
co.cm
com.cm
gov.cm
net.cm
cn
ac.cn
com.cn
edu.cn
gov.cn
mil.cn
net.cn
org.cn
\u516C\u53F8.cn
\u7DB2\u7D61.cn
\u7F51\u7EDC.cn
ah.cn
bj.cn
cq.cn
fj.cn
gd.cn
gs.cn
gx.cn
gz.cn
ha.cn
hb.cn
he.cn
hi.cn
hk.cn
hl.cn
hn.cn
jl.cn
js.cn
jx.cn
ln.cn
mo.cn
nm.cn
nx.cn
qh.cn
sc.cn
sd.cn
sh.cn
sn.cn
sx.cn
tj.cn
tw.cn
xj.cn
xz.cn
yn.cn
zj.cn
co
com.co
edu.co
gov.co
mil.co
net.co
nom.co
org.co
com
coop
cr
ac.cr
co.cr
ed.cr
fi.cr
go.cr
or.cr
sa.cr
cu
com.cu
edu.cu
gob.cu
inf.cu
nat.cu
net.cu
org.cu
cv
com.cv
edu.cv
id.cv
int.cv
net.cv
nome.cv
org.cv
publ.cv
cw
com.cw
edu.cw
net.cw
org.cw
cx
gov.cx
cy
ac.cy
biz.cy
com.cy
ekloges.cy
gov.cy
ltd.cy
mil.cy
net.cy
org.cy
press.cy
pro.cy
tm.cy
cz
gov.cz
de
dj
dk
dm
co.dm
com.dm
edu.dm
gov.dm
net.dm
org.dm
do
art.do
com.do
edu.do
gob.do
gov.do
mil.do
net.do
org.do
sld.do
web.do
dz
art.dz
asso.dz
com.dz
edu.dz
gov.dz
net.dz
org.dz
pol.dz
soc.dz
tm.dz
ec
abg.ec
adm.ec
agron.ec
arqt.ec
art.ec
bar.ec
chef.ec
com.ec
cont.ec
cpa.ec
cue.ec
dent.ec
dgn.ec
disco.ec
doc.ec
edu.ec
eng.ec
esm.ec
fin.ec
fot.ec
gal.ec
gob.ec
gov.ec
gye.ec
ibr.ec
info.ec
k12.ec
lat.ec
loj.ec
med.ec
mil.ec
mktg.ec
mon.ec
net.ec
ntr.ec
odont.ec
org.ec
pro.ec
prof.ec
psic.ec
psiq.ec
pub.ec
rio.ec
rrpp.ec
sal.ec
tech.ec
tul.ec
tur.ec
uio.ec
vet.ec
xxx.ec
edu
ee
aip.ee
com.ee
edu.ee
fie.ee
gov.ee
lib.ee
med.ee
org.ee
pri.ee
riik.ee
eg
ac.eg
com.eg
edu.eg
eun.eg
gov.eg
info.eg
me.eg
mil.eg
name.eg
net.eg
org.eg
sci.eg
sport.eg
tv.eg
*.er
es
com.es
edu.es
gob.es
nom.es
org.es
et
biz.et
com.et
edu.et
gov.et
info.et
name.et
net.et
org.et
eu
fi
aland.fi
fj
ac.fj
biz.fj
com.fj
edu.fj
gov.fj
id.fj
info.fj
mil.fj
name.fj
net.fj
org.fj
pro.fj
*.fk
fm
com.fm
edu.fm
net.fm
org.fm
fo
fr
asso.fr
com.fr
gouv.fr
nom.fr
prd.fr
tm.fr
avoues.fr
cci.fr
greta.fr
huissier-justice.fr
ga
gb
gd
edu.gd
gov.gd
ge
com.ge
cyb.ge
edu.ge
gov.ge
llc.ge
net.ge
online.ge
org.ge
pvt.ge
school.ge
tnx.ge
gf
gg
co.gg
net.gg
org.gg
gh
biz.gh
com.gh
edu.gh
gov.gh
mil.gh
net.gh
org.gh
gi
com.gi
edu.gi
gov.gi
ltd.gi
mod.gi
org.gi
gl
co.gl
com.gl
edu.gl
net.gl
org.gl
gm
gn
ac.gn
com.gn
edu.gn
gov.gn
net.gn
org.gn
gov
gp
asso.gp
com.gp
edu.gp
mobi.gp
net.gp
org.gp
gq
gr
com.gr
edu.gr
gov.gr
net.gr
org.gr
gs
gt
com.gt
edu.gt
gob.gt
ind.gt
mil.gt
net.gt
org.gt
gu
com.gu
edu.gu
gov.gu
guam.gu
info.gu
net.gu
org.gu
web.gu
gw
gy
co.gy
com.gy
edu.gy
gov.gy
net.gy
org.gy
hk
com.hk
edu.hk
gov.hk
idv.hk
net.hk
org.hk
\u4E2A\u4EBA.hk
\u500B\u4EBA.hk
\u516C\u53F8.hk
\u653F\u5E9C.hk
\u654E\u80B2.hk
\u6559\u80B2.hk
\u7B87\u4EBA.hk
\u7D44\u7E54.hk
\u7D44\u7EC7.hk
\u7DB2\u7D61.hk
\u7DB2\u7EDC.hk
\u7EC4\u7E54.hk
\u7EC4\u7EC7.hk
\u7F51\u7D61.hk
\u7F51\u7EDC.hk
hm
hn
com.hn
edu.hn
gob.hn
mil.hn
net.hn
org.hn
hr
com.hr
from.hr
iz.hr
name.hr
ht
adult.ht
art.ht
asso.ht
com.ht
coop.ht
edu.ht
firm.ht
gouv.ht
info.ht
med.ht
net.ht
org.ht
perso.ht
pol.ht
pro.ht
rel.ht
shop.ht
hu
2000.hu
agrar.hu
bolt.hu
casino.hu
city.hu
co.hu
erotica.hu
erotika.hu
film.hu
forum.hu
games.hu
hotel.hu
info.hu
ingatlan.hu
jogasz.hu
konyvelo.hu
lakas.hu
media.hu
news.hu
org.hu
priv.hu
reklam.hu
sex.hu
shop.hu
sport.hu
suli.hu
szex.hu
tm.hu
tozsde.hu
utazas.hu
video.hu
id
ac.id
ai.id
biz.id
co.id
desa.id
go.id
kop.id
mil.id
my.id
net.id
or.id
ponpes.id
sch.id
web.id
\u1B29\u1B2E\u1B36.id
ie
gov.ie
il
ac.il
co.il
gov.il
idf.il
k12.il
muni.il
net.il
org.il
\u05D9\u05E9\u05E8\u05D0\u05DC
\u05D0\u05E7\u05D3\u05DE\u05D9\u05D4.\u05D9\u05E9\u05E8\u05D0\u05DC
\u05D9\u05E9\u05D5\u05D1.\u05D9\u05E9\u05E8\u05D0\u05DC
\u05E6\u05D4\u05DC.\u05D9\u05E9\u05E8\u05D0\u05DC
\u05DE\u05DE\u05E9\u05DC.\u05D9\u05E9\u05E8\u05D0\u05DC
im
ac.im
co.im
ltd.co.im
plc.co.im
com.im
net.im
org.im
tt.im
tv.im
in
5g.in
6g.in
ac.in
aero.in
ai.in
alumni.in
am.in
bank.in
bihar.in
biz.in
business.in
ca.in
cn.in
co.in
com.in
coop.in
cs.in
delhi.in
dr.in
edu.in
er.in
fin.in
firm.in
gen.in
gov.in
gujarat.in
ind.in
info.in
int.in
internet.in
io.in
me.in
mil.in
net.in
nic.in
org.in
pg.in
post.in
pro.in
res.in
school.in
travel.in
tv.in
ub.in
uk.in
up.in
us.in
info
int
eu.int
io
co.io
com.io
edu.io
gov.io
mil.io
net.io
nom.io
org.io
iq
com.iq
edu.iq
gov.iq
mil.iq
net.iq
org.iq
ir
ac.ir
co.ir
gov.ir
id.ir
net.ir
org.ir
sch.ir
\u0627\u06CC\u0631\u0627\u0646.ir
\u0627\u064A\u0631\u0627\u0646.ir
is
it
edu.it
gov.it
abr.it
abruzzo.it
aosta-valley.it
aostavalley.it
bas.it
basilicata.it
cal.it
calabria.it
cam.it
campania.it
emilia-romagna.it
emiliaromagna.it
emr.it
friuli-v-giulia.it
friuli-ve-giulia.it
friuli-vegiulia.it
friuli-venezia-giulia.it
friuli-veneziagiulia.it
friuli-vgiulia.it
friuliv-giulia.it
friulive-giulia.it
friulivegiulia.it
friulivenezia-giulia.it
friuliveneziagiulia.it
friulivgiulia.it
fvg.it
laz.it
lazio.it
lig.it
liguria.it
lom.it
lombardia.it
lombardy.it
lucania.it
mar.it
marche.it
mol.it
molise.it
piedmont.it
piemonte.it
pmn.it
pug.it
puglia.it
sar.it
sardegna.it
sardinia.it
sic.it
sicilia.it
sicily.it
taa.it
tos.it
toscana.it
trentin-sud-tirol.it
trentin-s\xFCd-tirol.it
trentin-sudtirol.it
trentin-s\xFCdtirol.it
trentin-sued-tirol.it
trentin-suedtirol.it
trentino-a-adige.it
trentino-aadige.it
trentino-alto-adige.it
trentino-altoadige.it
trentino-s-tirol.it
trentino-stirol.it
trentino-sud-tirol.it
trentino-s\xFCd-tirol.it
trentino-sudtirol.it
trentino-s\xFCdtirol.it
trentino-sued-tirol.it
trentino-suedtirol.it
trentinoa-adige.it
trentinoaadige.it
trentinoalto-adige.it
trentinoaltoadige.it
trentinos-tirol.it
trentinostirol.it
trentinosud-tirol.it
trentinos\xFCd-tirol.it
trentinos\xFCdtirol.it
trentinosued-tirol.it
trentinosuedtirol.it
trentinsud-tirol.it
trentins\xFCd-tirol.it
trentinsudtirol.it
trentins\xFCdtirol.it
trentinsued-tirol.it
trentinsuedtirol.it
tuscany.it
umb.it
umbria.it
val-d-aosta.it
val-daosta.it
vald-aosta.it
valle-aosta.it
valle-d-aosta.it
valle-daosta.it
valleaosta.it
valled-aosta.it
valledaosta.it
vallee-aoste.it
vall\xE9e-aoste.it
vallee-d-aoste.it
vall\xE9e-d-aoste.it
valleeaoste.it
vall\xE9eaoste.it
valleedaoste.it
vall\xE9edaoste.it
vao.it
vda.it
ven.it
veneto.it
ag.it
agrigento.it
al.it
alessandria.it
alto-adige.it
altoadige.it
an.it
ancona.it
andria-barletta-trani.it
andria-trani-barletta.it
andriabarlettatrani.it
andriatranibarletta.it
ao.it
aosta.it
aoste.it
ap.it
aq.it
ar.it
arezzo.it
ascoli-piceno.it
ascolipiceno.it
asti.it
at.it
av.it
avellino.it
ba.it
balsan.it
balsan-sudtirol.it
balsan-s\xFCdtirol.it
balsan-suedtirol.it
bari.it
barletta-trani-andria.it
barlettatraniandria.it
belluno.it
benevento.it
bergamo.it
bg.it
bi.it
biella.it
bl.it
bn.it
bo.it
bologna.it
bolzano.it
bolzano-altoadige.it
bozen.it
bozen-sudtirol.it
bozen-s\xFCdtirol.it
bozen-suedtirol.it
br.it
brescia.it
brindisi.it
bs.it
bt.it
bulsan.it
bulsan-sudtirol.it
bulsan-s\xFCdtirol.it
bulsan-suedtirol.it
bz.it
ca.it
cagliari.it
caltanissetta.it
campidano-medio.it
campidanomedio.it
campobasso.it
carbonia-iglesias.it
carboniaiglesias.it
carrara-massa.it
carraramassa.it
caserta.it
catania.it
catanzaro.it
cb.it
ce.it
cesena-forli.it
cesena-forl\xEC.it
cesenaforli.it
cesenaforl\xEC.it
ch.it
chieti.it
ci.it
cl.it
cn.it
co.it
como.it
cosenza.it
cr.it
cremona.it
crotone.it
cs.it
ct.it
cuneo.it
cz.it
dell-ogliastra.it
dellogliastra.it
en.it
enna.it
fc.it
fe.it
fermo.it
ferrara.it
fg.it
fi.it
firenze.it
florence.it
fm.it
foggia.it
forli-cesena.it
forl\xEC-cesena.it
forlicesena.it
forl\xECcesena.it
fr.it
frosinone.it
ge.it
genoa.it
genova.it
go.it
gorizia.it
gr.it
grosseto.it
iglesias-carbonia.it
iglesiascarbonia.it
im.it
imperia.it
is.it
isernia.it
kr.it
la-spezia.it
laquila.it
laspezia.it
latina.it
lc.it
le.it
lecce.it
lecco.it
li.it
livorno.it
lo.it
lodi.it
lt.it
lu.it
lucca.it
macerata.it
mantova.it
massa-carrara.it
massacarrara.it
matera.it
mb.it
mc.it
me.it
medio-campidano.it
mediocampidano.it
messina.it
mi.it
milan.it
milano.it
mn.it
mo.it
modena.it
monza.it
monza-brianza.it
monza-e-della-brianza.it
monzabrianza.it
monzaebrianza.it
monzaedellabrianza.it
ms.it
mt.it
na.it
naples.it
napoli.it
no.it
novara.it
nu.it
nuoro.it
og.it
ogliastra.it
olbia-tempio.it
olbiatempio.it
or.it
oristano.it
ot.it
pa.it
padova.it
padua.it
palermo.it
parma.it
pavia.it
pc.it
pd.it
pe.it
perugia.it
pesaro-urbino.it
pesarourbino.it
pescara.it
pg.it
pi.it
piacenza.it
pisa.it
pistoia.it
pn.it
po.it
pordenone.it
potenza.it
pr.it
prato.it
pt.it
pu.it
pv.it
pz.it
ra.it
ragusa.it
ravenna.it
rc.it
re.it
reggio-calabria.it
reggio-emilia.it
reggiocalabria.it
reggioemilia.it
rg.it
ri.it
rieti.it
rimini.it
rm.it
rn.it
ro.it
roma.it
rome.it
rovigo.it
sa.it
salerno.it
sassari.it
savona.it
si.it
siena.it
siracusa.it
so.it
sondrio.it
sp.it
sr.it
ss.it
su.it
sud-sardegna.it
sudsardegna.it
s\xFCdtirol.it
suedtirol.it
sv.it
ta.it
taranto.it
te.it
tempio-olbia.it
tempioolbia.it
teramo.it
terni.it
tn.it
to.it
torino.it
tp.it
tr.it
trani-andria-barletta.it
trani-barletta-andria.it
traniandriabarletta.it
tranibarlettaandria.it
trapani.it
trentino.it
trento.it
treviso.it
trieste.it
ts.it
turin.it
tv.it
ud.it
udine.it
urbino-pesaro.it
urbinopesaro.it
va.it
varese.it
vb.it
vc.it
ve.it
venezia.it
venice.it
verbania.it
verbano-cusio-ossola.it
vercelli.it
verona.it
vi.it
vibo-valentia.it
vibovalentia.it
vicenza.it
viterbo.it
vr.it
vs.it
vt.it
vv.it
je
co.je
net.je
org.je
*.jm
jo
agri.jo
ai.jo
com.jo
edu.jo
eng.jo
fm.jo
gov.jo
mil.jo
net.jo
org.jo
per.jo
phd.jo
sch.jo
tv.jo
jobs
jp
ac.jp
ad.jp
co.jp
ed.jp
go.jp
gr.jp
lg.jp
ne.jp
or.jp
aichi.jp
akita.jp
aomori.jp
chiba.jp
ehime.jp
fukui.jp
fukuoka.jp
fukushima.jp
gifu.jp
gunma.jp
hiroshima.jp
hokkaido.jp
hyogo.jp
ibaraki.jp
ishikawa.jp
iwate.jp
kagawa.jp
kagoshima.jp
kanagawa.jp
kochi.jp
kumamoto.jp
kyoto.jp
mie.jp
miyagi.jp
miyazaki.jp
nagano.jp
nagasaki.jp
nara.jp
niigata.jp
oita.jp
okayama.jp
okinawa.jp
osaka.jp
saga.jp
saitama.jp
shiga.jp
shimane.jp
shizuoka.jp
tochigi.jp
tokushima.jp
tokyo.jp
tottori.jp
toyama.jp
wakayama.jp
yamagata.jp
yamaguchi.jp
yamanashi.jp
\u4E09\u91CD.jp
\u4EAC\u90FD.jp
\u4F50\u8CC0.jp
\u5175\u5EAB.jp
\u5317\u6D77\u9053.jp
\u5343\u8449.jp
\u548C\u6B4C\u5C71.jp
\u57FC\u7389.jp
\u5927\u5206.jp
\u5927\u962A.jp
\u5948\u826F.jp
\u5BAE\u57CE.jp
\u5BAE\u5D0E.jp
\u5BCC\u5C71.jp
\u5C71\u53E3.jp
\u5C71\u5F62.jp
\u5C71\u68A8.jp
\u5C90\u961C.jp
\u5CA1\u5C71.jp
\u5CA9\u624B.jp
\u5CF6\u6839.jp
\u5E83\u5CF6.jp
\u5FB3\u5CF6.jp
\u611B\u5A9B.jp
\u611B\u77E5.jp
\u65B0\u6F5F.jp
\u6771\u4EAC.jp
\u6803\u6728.jp
\u6C96\u7E04.jp
\u6ECB\u8CC0.jp
\u718A\u672C.jp
\u77F3\u5DDD.jp
\u795E\u5948\u5DDD.jp
\u798F\u4E95.jp
\u798F\u5CA1.jp
\u798F\u5CF6.jp
\u79CB\u7530.jp
\u7FA4\u99AC.jp
\u8328\u57CE.jp
\u9577\u5D0E.jp
\u9577\u91CE.jp
\u9752\u68EE.jp
\u9759\u5CA1.jp
\u9999\u5DDD.jp
\u9AD8\u77E5.jp
\u9CE5\u53D6.jp
\u9E7F\u5150\u5CF6.jp
*.kawasaki.jp
!city.kawasaki.jp
*.kitakyushu.jp
!city.kitakyushu.jp
*.kobe.jp
!city.kobe.jp
*.nagoya.jp
!city.nagoya.jp
*.sapporo.jp
!city.sapporo.jp
*.sendai.jp
!city.sendai.jp
*.yokohama.jp
!city.yokohama.jp
aisai.aichi.jp
ama.aichi.jp
anjo.aichi.jp
asuke.aichi.jp
chiryu.aichi.jp
chita.aichi.jp
fuso.aichi.jp
gamagori.aichi.jp
handa.aichi.jp
hazu.aichi.jp
hekinan.aichi.jp
higashiura.aichi.jp
ichinomiya.aichi.jp
inazawa.aichi.jp
inuyama.aichi.jp
isshiki.aichi.jp
iwakura.aichi.jp
kanie.aichi.jp
kariya.aichi.jp
kasugai.aichi.jp
kira.aichi.jp
kiyosu.aichi.jp
komaki.aichi.jp
konan.aichi.jp
kota.aichi.jp
mihama.aichi.jp
miyoshi.aichi.jp
nishio.aichi.jp
nisshin.aichi.jp
obu.aichi.jp
oguchi.aichi.jp
oharu.aichi.jp
okazaki.aichi.jp
owariasahi.aichi.jp
seto.aichi.jp
shikatsu.aichi.jp
shinshiro.aichi.jp
shitara.aichi.jp
tahara.aichi.jp
takahama.aichi.jp
tobishima.aichi.jp
toei.aichi.jp
togo.aichi.jp
tokai.aichi.jp
tokoname.aichi.jp
toyoake.aichi.jp
toyohashi.aichi.jp
toyokawa.aichi.jp
toyone.aichi.jp
toyota.aichi.jp
tsushima.aichi.jp
yatomi.aichi.jp
akita.akita.jp
daisen.akita.jp
fujisato.akita.jp
gojome.akita.jp
hachirogata.akita.jp
happou.akita.jp
higashinaruse.akita.jp
honjo.akita.jp
honjyo.akita.jp
ikawa.akita.jp
kamikoani.akita.jp
kamioka.akita.jp
katagami.akita.jp
kazuno.akita.jp
kitaakita.akita.jp
kosaka.akita.jp
kyowa.akita.jp
misato.akita.jp
mitane.akita.jp
moriyoshi.akita.jp
nikaho.akita.jp
noshiro.akita.jp
odate.akita.jp
oga.akita.jp
ogata.akita.jp
semboku.akita.jp
yokote.akita.jp
yurihonjo.akita.jp
aomori.aomori.jp
gonohe.aomori.jp
hachinohe.aomori.jp
hashikami.aomori.jp
hiranai.aomori.jp
hirosaki.aomori.jp
itayanagi.aomori.jp
kuroishi.aomori.jp
misawa.aomori.jp
mutsu.aomori.jp
nakadomari.aomori.jp
noheji.aomori.jp
oirase.aomori.jp
owani.aomori.jp
rokunohe.aomori.jp
sannohe.aomori.jp
shichinohe.aomori.jp
shingo.aomori.jp
takko.aomori.jp
towada.aomori.jp
tsugaru.aomori.jp
tsuruta.aomori.jp
abiko.chiba.jp
asahi.chiba.jp
chonan.chiba.jp
chosei.chiba.jp
choshi.chiba.jp
chuo.chiba.jp
funabashi.chiba.jp
futtsu.chiba.jp
hanamigawa.chiba.jp
ichihara.chiba.jp
ichikawa.chiba.jp
ichinomiya.chiba.jp
inzai.chiba.jp
isumi.chiba.jp
kamagaya.chiba.jp
kamogawa.chiba.jp
kashiwa.chiba.jp
katori.chiba.jp
katsuura.chiba.jp
kimitsu.chiba.jp
kisarazu.chiba.jp
kozaki.chiba.jp
kujukuri.chiba.jp
kyonan.chiba.jp
matsudo.chiba.jp
midori.chiba.jp
mihama.chiba.jp
minamiboso.chiba.jp
mobara.chiba.jp
mutsuzawa.chiba.jp
nagara.chiba.jp
nagareyama.chiba.jp
narashino.chiba.jp
narita.chiba.jp
noda.chiba.jp
oamishirasato.chiba.jp
omigawa.chiba.jp
onjuku.chiba.jp
otaki.chiba.jp
sakae.chiba.jp
sakura.chiba.jp
shimofusa.chiba.jp
shirako.chiba.jp
shiroi.chiba.jp
shisui.chiba.jp
sodegaura.chiba.jp
sosa.chiba.jp
tako.chiba.jp
tateyama.chiba.jp
togane.chiba.jp
tohnosho.chiba.jp
tomisato.chiba.jp
urayasu.chiba.jp
yachimata.chiba.jp
yachiyo.chiba.jp
yokaichiba.chiba.jp
yokoshibahikari.chiba.jp
yotsukaido.chiba.jp
ainan.ehime.jp
honai.ehime.jp
ikata.ehime.jp
imabari.ehime.jp
iyo.ehime.jp
kamijima.ehime.jp
kihoku.ehime.jp
kumakogen.ehime.jp
masaki.ehime.jp
matsuno.ehime.jp
matsuyama.ehime.jp
namikata.ehime.jp
niihama.ehime.jp
ozu.ehime.jp
saijo.ehime.jp
seiyo.ehime.jp
shikokuchuo.ehime.jp
tobe.ehime.jp
toon.ehime.jp
uchiko.ehime.jp
uwajima.ehime.jp
yawatahama.ehime.jp
echizen.fukui.jp
eiheiji.fukui.jp
fukui.fukui.jp
ikeda.fukui.jp
katsuyama.fukui.jp
mihama.fukui.jp
minamiechizen.fukui.jp
obama.fukui.jp
ohi.fukui.jp
ono.fukui.jp
sabae.fukui.jp
sakai.fukui.jp
takahama.fukui.jp
tsuruga.fukui.jp
wakasa.fukui.jp
ashiya.fukuoka.jp
buzen.fukuoka.jp
chikugo.fukuoka.jp
chikuho.fukuoka.jp
chikujo.fukuoka.jp
chikushino.fukuoka.jp
chikuzen.fukuoka.jp
chuo.fukuoka.jp
dazaifu.fukuoka.jp
fukuchi.fukuoka.jp
hakata.fukuoka.jp
higashi.fukuoka.jp
hirokawa.fukuoka.jp
hisayama.fukuoka.jp
iizuka.fukuoka.jp
inatsuki.fukuoka.jp
kaho.fukuoka.jp
kasuga.fukuoka.jp
kasuya.fukuoka.jp
kawara.fukuoka.jp
keisen.fukuoka.jp
koga.fukuoka.jp
kurate.fukuoka.jp
kurogi.fukuoka.jp
kurume.fukuoka.jp
minami.fukuoka.jp
miyako.fukuoka.jp
miyama.fukuoka.jp
miyawaka.fukuoka.jp
mizumaki.fukuoka.jp
munakata.fukuoka.jp
nakagawa.fukuoka.jp
nakama.fukuoka.jp
nishi.fukuoka.jp
nogata.fukuoka.jp
ogori.fukuoka.jp
okagaki.fukuoka.jp
okawa.fukuoka.jp
oki.fukuoka.jp
omuta.fukuoka.jp
onga.fukuoka.jp
onojo.fukuoka.jp
oto.fukuoka.jp
saigawa.fukuoka.jp
sasaguri.fukuoka.jp
shingu.fukuoka.jp
shinyoshitomi.fukuoka.jp
shonai.fukuoka.jp
soeda.fukuoka.jp
sue.fukuoka.jp
tachiarai.fukuoka.jp
tagawa.fukuoka.jp
takata.fukuoka.jp
toho.fukuoka.jp
toyotsu.fukuoka.jp
tsuiki.fukuoka.jp
ukiha.fukuoka.jp
umi.fukuoka.jp
usui.fukuoka.jp
yamada.fukuoka.jp
yame.fukuoka.jp
yanagawa.fukuoka.jp
yukuhashi.fukuoka.jp
aizubange.fukushima.jp
aizumisato.fukushima.jp
aizuwakamatsu.fukushima.jp
asakawa.fukushima.jp
bandai.fukushima.jp
date.fukushima.jp
fukushima.fukushima.jp
furudono.fukushima.jp
futaba.fukushima.jp
hanawa.fukushima.jp
higashi.fukushima.jp
hirata.fukushima.jp
hirono.fukushima.jp
iitate.fukushima.jp
inawashiro.fukushima.jp
ishikawa.fukushima.jp
iwaki.fukushima.jp
izumizaki.fukushima.jp
kagamiishi.fukushima.jp
kaneyama.fukushima.jp
kawamata.fukushima.jp
kitakata.fukushima.jp
kitashiobara.fukushima.jp
koori.fukushima.jp
koriyama.fukushima.jp
kunimi.fukushima.jp
miharu.fukushima.jp
mishima.fukushima.jp
namie.fukushima.jp
nango.fukushima.jp
nishiaizu.fukushima.jp
nishigo.fukushima.jp
okuma.fukushima.jp
omotego.fukushima.jp
ono.fukushima.jp
otama.fukushima.jp
samegawa.fukushima.jp
shimogo.fukushima.jp
shirakawa.fukushima.jp
showa.fukushima.jp
soma.fukushima.jp
sukagawa.fukushima.jp
taishin.fukushima.jp
tamakawa.fukushima.jp
tanagura.fukushima.jp
tenei.fukushima.jp
yabuki.fukushima.jp
yamato.fukushima.jp
yamatsuri.fukushima.jp
yanaizu.fukushima.jp
yugawa.fukushima.jp
anpachi.gifu.jp
ena.gifu.jp
gifu.gifu.jp
ginan.gifu.jp
godo.gifu.jp
gujo.gifu.jp
hashima.gifu.jp
hichiso.gifu.jp
hida.gifu.jp
higashishirakawa.gifu.jp
ibigawa.gifu.jp
ikeda.gifu.jp
kakamigahara.gifu.jp
kani.gifu.jp
kasahara.gifu.jp
kasamatsu.gifu.jp
kawaue.gifu.jp
kitagata.gifu.jp
mino.gifu.jp
minokamo.gifu.jp
mitake.gifu.jp
mizunami.gifu.jp
motosu.gifu.jp
nakatsugawa.gifu.jp
ogaki.gifu.jp
sakahogi.gifu.jp
seki.gifu.jp
sekigahara.gifu.jp
shirakawa.gifu.jp
tajimi.gifu.jp
takayama.gifu.jp
tarui.gifu.jp
toki.gifu.jp
tomika.gifu.jp
wanouchi.gifu.jp
yamagata.gifu.jp
yaotsu.gifu.jp
yoro.gifu.jp
annaka.gunma.jp
chiyoda.gunma.jp
fujioka.gunma.jp
higashiagatsuma.gunma.jp
isesaki.gunma.jp
itakura.gunma.jp
kanna.gunma.jp
kanra.gunma.jp
katashina.gunma.jp
kawaba.gunma.jp
kiryu.gunma.jp
kusatsu.gunma.jp
maebashi.gunma.jp
meiwa.gunma.jp
midori.gunma.jp
minakami.gunma.jp
naganohara.gunma.jp
nakanojo.gunma.jp
nanmoku.gunma.jp
numata.gunma.jp
oizumi.gunma.jp
ora.gunma.jp
ota.gunma.jp
shibukawa.gunma.jp
shimonita.gunma.jp
shinto.gunma.jp
showa.gunma.jp
takasaki.gunma.jp
takayama.gunma.jp
tamamura.gunma.jp
tatebayashi.gunma.jp
tomioka.gunma.jp
tsukiyono.gunma.jp
tsumagoi.gunma.jp
ueno.gunma.jp
yoshioka.gunma.jp
asaminami.hiroshima.jp
daiwa.hiroshima.jp
etajima.hiroshima.jp
fuchu.hiroshima.jp
fukuyama.hiroshima.jp
hatsukaichi.hiroshima.jp
higashihiroshima.hiroshima.jp
hongo.hiroshima.jp
jinsekikogen.hiroshima.jp
kaita.hiroshima.jp
kui.hiroshima.jp
kumano.hiroshima.jp
kure.hiroshima.jp
mihara.hiroshima.jp
miyoshi.hiroshima.jp
naka.hiroshima.jp
onomichi.hiroshima.jp
osakikamijima.hiroshima.jp
otake.hiroshima.jp
saka.hiroshima.jp
sera.hiroshima.jp
seranishi.hiroshima.jp
shinichi.hiroshima.jp
shobara.hiroshima.jp
takehara.hiroshima.jp
abashiri.hokkaido.jp
abira.hokkaido.jp
aibetsu.hokkaido.jp
akabira.hokkaido.jp
akkeshi.hokkaido.jp
asahikawa.hokkaido.jp
ashibetsu.hokkaido.jp
ashoro.hokkaido.jp
assabu.hokkaido.jp
atsuma.hokkaido.jp
bibai.hokkaido.jp
biei.hokkaido.jp
bifuka.hokkaido.jp
bihoro.hokkaido.jp
biratori.hokkaido.jp
chippubetsu.hokkaido.jp
chitose.hokkaido.jp
date.hokkaido.jp
ebetsu.hokkaido.jp
embetsu.hokkaido.jp
eniwa.hokkaido.jp
erimo.hokkaido.jp
esan.hokkaido.jp
esashi.hokkaido.jp
fukagawa.hokkaido.jp
fukushima.hokkaido.jp
furano.hokkaido.jp
furubira.hokkaido.jp
haboro.hokkaido.jp
hakodate.hokkaido.jp
hamatonbetsu.hokkaido.jp
hidaka.hokkaido.jp
higashikagura.hokkaido.jp
higashikawa.hokkaido.jp
hiroo.hokkaido.jp
hokuryu.hokkaido.jp
hokuto.hokkaido.jp
honbetsu.hokkaido.jp
horokanai.hokkaido.jp
horonobe.hokkaido.jp
ikeda.hokkaido.jp
imakane.hokkaido.jp
ishikari.hokkaido.jp
iwamizawa.hokkaido.jp
iwanai.hokkaido.jp
kamifurano.hokkaido.jp
kamikawa.hokkaido.jp
kamishihoro.hokkaido.jp
kamisunagawa.hokkaido.jp
kamoenai.hokkaido.jp
kayabe.hokkaido.jp
kembuchi.hokkaido.jp
kikonai.hokkaido.jp
kimobetsu.hokkaido.jp
kitahiroshima.hokkaido.jp
kitami.hokkaido.jp
kiyosato.hokkaido.jp
koshimizu.hokkaido.jp
kunneppu.hokkaido.jp
kuriyama.hokkaido.jp
kuromatsunai.hokkaido.jp
kushiro.hokkaido.jp
kutchan.hokkaido.jp
kyowa.hokkaido.jp
mashike.hokkaido.jp
matsumae.hokkaido.jp
mikasa.hokkaido.jp
minamifurano.hokkaido.jp
mombetsu.hokkaido.jp
moseushi.hokkaido.jp
mukawa.hokkaido.jp
muroran.hokkaido.jp
naie.hokkaido.jp
nakagawa.hokkaido.jp
nakasatsunai.hokkaido.jp
nakatombetsu.hokkaido.jp
nanae.hokkaido.jp
nanporo.hokkaido.jp
nayoro.hokkaido.jp
nemuro.hokkaido.jp
niikappu.hokkaido.jp
niki.hokkaido.jp
nishiokoppe.hokkaido.jp
noboribetsu.hokkaido.jp
numata.hokkaido.jp
obihiro.hokkaido.jp
obira.hokkaido.jp
oketo.hokkaido.jp
okoppe.hokkaido.jp
otaru.hokkaido.jp
otobe.hokkaido.jp
otofuke.hokkaido.jp
otoineppu.hokkaido.jp
oumu.hokkaido.jp
ozora.hokkaido.jp
pippu.hokkaido.jp
rankoshi.hokkaido.jp
rebun.hokkaido.jp
rikubetsu.hokkaido.jp
rishiri.hokkaido.jp
rishirifuji.hokkaido.jp
saroma.hokkaido.jp
sarufutsu.hokkaido.jp
shakotan.hokkaido.jp
shari.hokkaido.jp
shibecha.hokkaido.jp
shibetsu.hokkaido.jp
shikabe.hokkaido.jp
shikaoi.hokkaido.jp
shimamaki.hokkaido.jp
shimizu.hokkaido.jp
shimokawa.hokkaido.jp
shinshinotsu.hokkaido.jp
shintoku.hokkaido.jp
shiranuka.hokkaido.jp
shiraoi.hokkaido.jp
shiriuchi.hokkaido.jp
sobetsu.hokkaido.jp
sunagawa.hokkaido.jp
taiki.hokkaido.jp
takasu.hokkaido.jp
takikawa.hokkaido.jp
takinoue.hokkaido.jp
teshikaga.hokkaido.jp
tobetsu.hokkaido.jp
tohma.hokkaido.jp
tomakomai.hokkaido.jp
tomari.hokkaido.jp
toya.hokkaido.jp
toyako.hokkaido.jp
toyotomi.hokkaido.jp
toyoura.hokkaido.jp
tsubetsu.hokkaido.jp
tsukigata.hokkaido.jp
urakawa.hokkaido.jp
urausu.hokkaido.jp
uryu.hokkaido.jp
utashinai.hokkaido.jp
wakkanai.hokkaido.jp
wassamu.hokkaido.jp
yakumo.hokkaido.jp
yoichi.hokkaido.jp
aioi.hyogo.jp
akashi.hyogo.jp
ako.hyogo.jp
amagasaki.hyogo.jp
aogaki.hyogo.jp
asago.hyogo.jp
ashiya.hyogo.jp
awaji.hyogo.jp
fukusaki.hyogo.jp
goshiki.hyogo.jp
harima.hyogo.jp
himeji.hyogo.jp
ichikawa.hyogo.jp
inagawa.hyogo.jp
itami.hyogo.jp
kakogawa.hyogo.jp
kamigori.hyogo.jp
kamikawa.hyogo.jp
kasai.hyogo.jp
kasuga.hyogo.jp
kawanishi.hyogo.jp
miki.hyogo.jp
minamiawaji.hyogo.jp
nishinomiya.hyogo.jp
nishiwaki.hyogo.jp
ono.hyogo.jp
sanda.hyogo.jp
sannan.hyogo.jp
sasayama.hyogo.jp
sayo.hyogo.jp
shingu.hyogo.jp
shinonsen.hyogo.jp
shiso.hyogo.jp
sumoto.hyogo.jp
taishi.hyogo.jp
taka.hyogo.jp
takarazuka.hyogo.jp
takasago.hyogo.jp
takino.hyogo.jp
tamba.hyogo.jp
tatsuno.hyogo.jp
toyooka.hyogo.jp
yabu.hyogo.jp
yashiro.hyogo.jp
yoka.hyogo.jp
yokawa.hyogo.jp
ami.ibaraki.jp
asahi.ibaraki.jp
bando.ibaraki.jp
chikusei.ibaraki.jp
daigo.ibaraki.jp
fujishiro.ibaraki.jp
hitachi.ibaraki.jp
hitachinaka.ibaraki.jp
hitachiomiya.ibaraki.jp
hitachiota.ibaraki.jp
ibaraki.ibaraki.jp
ina.ibaraki.jp
inashiki.ibaraki.jp
itako.ibaraki.jp
iwama.ibaraki.jp
joso.ibaraki.jp
kamisu.ibaraki.jp
kasama.ibaraki.jp
kashima.ibaraki.jp
kasumigaura.ibaraki.jp
koga.ibaraki.jp
miho.ibaraki.jp
mito.ibaraki.jp
moriya.ibaraki.jp
naka.ibaraki.jp
namegata.ibaraki.jp
oarai.ibaraki.jp
ogawa.ibaraki.jp
omitama.ibaraki.jp
ryugasaki.ibaraki.jp
sakai.ibaraki.jp
sakuragawa.ibaraki.jp
shimodate.ibaraki.jp
shimotsuma.ibaraki.jp
shirosato.ibaraki.jp
sowa.ibaraki.jp
suifu.ibaraki.jp
takahagi.ibaraki.jp
tamatsukuri.ibaraki.jp
tokai.ibaraki.jp
tomobe.ibaraki.jp
tone.ibaraki.jp
toride.ibaraki.jp
tsuchiura.ibaraki.jp
tsukuba.ibaraki.jp
uchihara.ibaraki.jp
ushiku.ibaraki.jp
yachiyo.ibaraki.jp
yamagata.ibaraki.jp
yawara.ibaraki.jp
yuki.ibaraki.jp
anamizu.ishikawa.jp
hakui.ishikawa.jp
hakusan.ishikawa.jp
kaga.ishikawa.jp
kahoku.ishikawa.jp
kanazawa.ishikawa.jp
kawakita.ishikawa.jp
komatsu.ishikawa.jp
nakanoto.ishikawa.jp
nanao.ishikawa.jp
nomi.ishikawa.jp
nonoichi.ishikawa.jp
noto.ishikawa.jp
shika.ishikawa.jp
suzu.ishikawa.jp
tsubata.ishikawa.jp
tsurugi.ishikawa.jp
uchinada.ishikawa.jp
wajima.ishikawa.jp
fudai.iwate.jp
fujisawa.iwate.jp
hanamaki.iwate.jp
hiraizumi.iwate.jp
hirono.iwate.jp
ichinohe.iwate.jp
ichinoseki.iwate.jp
iwaizumi.iwate.jp
iwate.iwate.jp
joboji.iwate.jp
kamaishi.iwate.jp
kanegasaki.iwate.jp
karumai.iwate.jp
kawai.iwate.jp
kitakami.iwate.jp
kuji.iwate.jp
kunohe.iwate.jp
kuzumaki.iwate.jp
miyako.iwate.jp
mizusawa.iwate.jp
morioka.iwate.jp
ninohe.iwate.jp
noda.iwate.jp
ofunato.iwate.jp
oshu.iwate.jp
otsuchi.iwate.jp
rikuzentakata.iwate.jp
shiwa.iwate.jp
shizukuishi.iwate.jp
sumita.iwate.jp
tanohata.iwate.jp
tono.iwate.jp
yahaba.iwate.jp
yamada.iwate.jp
ayagawa.kagawa.jp
higashikagawa.kagawa.jp
kanonji.kagawa.jp
kotohira.kagawa.jp
manno.kagawa.jp
marugame.kagawa.jp
mitoyo.kagawa.jp
naoshima.kagawa.jp
sanuki.kagawa.jp
tadotsu.kagawa.jp
takamatsu.kagawa.jp
tonosho.kagawa.jp
uchinomi.kagawa.jp
utazu.kagawa.jp
zentsuji.kagawa.jp
akune.kagoshima.jp
amami.kagoshima.jp
hioki.kagoshima.jp
isa.kagoshima.jp
isen.kagoshima.jp
izumi.kagoshima.jp
kagoshima.kagoshima.jp
kanoya.kagoshima.jp
kawanabe.kagoshima.jp
kinko.kagoshima.jp
kouyama.kagoshima.jp
makurazaki.kagoshima.jp
matsumoto.kagoshima.jp
minamitane.kagoshima.jp
nakatane.kagoshima.jp
nishinoomote.kagoshima.jp
satsumasendai.kagoshima.jp
soo.kagoshima.jp
tarumizu.kagoshima.jp
yusui.kagoshima.jp
aikawa.kanagawa.jp
atsugi.kanagawa.jp
ayase.kanagawa.jp
chigasaki.kanagawa.jp
ebina.kanagawa.jp
fujisawa.kanagawa.jp
hadano.kanagawa.jp
hakone.kanagawa.jp
hiratsuka.kanagawa.jp
isehara.kanagawa.jp
kaisei.kanagawa.jp
kamakura.kanagawa.jp
kiyokawa.kanagawa.jp
matsuda.kanagawa.jp
minamiashigara.kanagawa.jp
miura.kanagawa.jp
nakai.kanagawa.jp
ninomiya.kanagawa.jp
odawara.kanagawa.jp
oi.kanagawa.jp
oiso.kanagawa.jp
sagamihara.kanagawa.jp
samukawa.kanagawa.jp
tsukui.kanagawa.jp
yamakita.kanagawa.jp
yamato.kanagawa.jp
yokosuka.kanagawa.jp
yugawara.kanagawa.jp
zama.kanagawa.jp
zushi.kanagawa.jp
aki.kochi.jp
geisei.kochi.jp
hidaka.kochi.jp
higashitsuno.kochi.jp
ino.kochi.jp
kagami.kochi.jp
kami.kochi.jp
kitagawa.kochi.jp
kochi.kochi.jp
mihara.kochi.jp
motoyama.kochi.jp
muroto.kochi.jp
nahari.kochi.jp
nakamura.kochi.jp
nankoku.kochi.jp
nishitosa.kochi.jp
niyodogawa.kochi.jp
ochi.kochi.jp
okawa.kochi.jp
otoyo.kochi.jp
otsuki.kochi.jp
sakawa.kochi.jp
sukumo.kochi.jp
susaki.kochi.jp
tosa.kochi.jp
tosashimizu.kochi.jp
toyo.kochi.jp
tsuno.kochi.jp
umaji.kochi.jp
yasuda.kochi.jp
yusuhara.kochi.jp
amakusa.kumamoto.jp
arao.kumamoto.jp
aso.kumamoto.jp
choyo.kumamoto.jp
gyokuto.kumamoto.jp
kamiamakusa.kumamoto.jp
kikuchi.kumamoto.jp
kumamoto.kumamoto.jp
mashiki.kumamoto.jp
mifune.kumamoto.jp
minamata.kumamoto.jp
minamioguni.kumamoto.jp
nagasu.kumamoto.jp
nishihara.kumamoto.jp
oguni.kumamoto.jp
ozu.kumamoto.jp
sumoto.kumamoto.jp
takamori.kumamoto.jp
uki.kumamoto.jp
uto.kumamoto.jp
yamaga.kumamoto.jp
yamato.kumamoto.jp
yatsushiro.kumamoto.jp
ayabe.kyoto.jp
fukuchiyama.kyoto.jp
higashiyama.kyoto.jp
ide.kyoto.jp
ine.kyoto.jp
joyo.kyoto.jp
kameoka.kyoto.jp
kamo.kyoto.jp
kita.kyoto.jp
kizu.kyoto.jp
kumiyama.kyoto.jp
kyotamba.kyoto.jp
kyotanabe.kyoto.jp
kyotango.kyoto.jp
maizuru.kyoto.jp
minami.kyoto.jp
minamiyamashiro.kyoto.jp
miyazu.kyoto.jp
muko.kyoto.jp
nagaokakyo.kyoto.jp
nakagyo.kyoto.jp
nantan.kyoto.jp
oyamazaki.kyoto.jp
sakyo.kyoto.jp
seika.kyoto.jp
tanabe.kyoto.jp
uji.kyoto.jp
ujitawara.kyoto.jp
wazuka.kyoto.jp
yamashina.kyoto.jp
yawata.kyoto.jp
asahi.mie.jp
inabe.mie.jp
ise.mie.jp
kameyama.mie.jp
kawagoe.mie.jp
kiho.mie.jp
kisosaki.mie.jp
kiwa.mie.jp
komono.mie.jp
kumano.mie.jp
kuwana.mie.jp
matsusaka.mie.jp
meiwa.mie.jp
mihama.mie.jp
minamiise.mie.jp
misugi.mie.jp
miyama.mie.jp
nabari.mie.jp
shima.mie.jp
suzuka.mie.jp
tado.mie.jp
taiki.mie.jp
taki.mie.jp
tamaki.mie.jp
toba.mie.jp
tsu.mie.jp
udono.mie.jp
ureshino.mie.jp
watarai.mie.jp
yokkaichi.mie.jp
furukawa.miyagi.jp
higashimatsushima.miyagi.jp
ishinomaki.miyagi.jp
iwanuma.miyagi.jp
kakuda.miyagi.jp
kami.miyagi.jp
kawasaki.miyagi.jp
marumori.miyagi.jp
matsushima.miyagi.jp
minamisanriku.miyagi.jp
misato.miyagi.jp
murata.miyagi.jp
natori.miyagi.jp
ogawara.miyagi.jp
ohira.miyagi.jp
onagawa.miyagi.jp
osaki.miyagi.jp
rifu.miyagi.jp
semine.miyagi.jp
shibata.miyagi.jp
shichikashuku.miyagi.jp
shikama.miyagi.jp
shiogama.miyagi.jp
shiroishi.miyagi.jp
tagajo.miyagi.jp
taiwa.miyagi.jp
tome.miyagi.jp
tomiya.miyagi.jp
wakuya.miyagi.jp
watari.miyagi.jp
yamamoto.miyagi.jp
zao.miyagi.jp
aya.miyazaki.jp
ebino.miyazaki.jp
gokase.miyazaki.jp
hyuga.miyazaki.jp
kadogawa.miyazaki.jp
kawaminami.miyazaki.jp
kijo.miyazaki.jp
kitagawa.miyazaki.jp
kitakata.miyazaki.jp
kitaura.miyazaki.jp
kobayashi.miyazaki.jp
kunitomi.miyazaki.jp
kushima.miyazaki.jp
mimata.miyazaki.jp
miyakonojo.miyazaki.jp
miyazaki.miyazaki.jp
morotsuka.miyazaki.jp
nichinan.miyazaki.jp
nishimera.miyazaki.jp
nobeoka.miyazaki.jp
saito.miyazaki.jp
shiiba.miyazaki.jp
shintomi.miyazaki.jp
takaharu.miyazaki.jp
takanabe.miyazaki.jp
takazaki.miyazaki.jp
tsuno.miyazaki.jp
achi.nagano.jp
agematsu.nagano.jp
anan.nagano.jp
aoki.nagano.jp
asahi.nagano.jp
azumino.nagano.jp
chikuhoku.nagano.jp
chikuma.nagano.jp
chino.nagano.jp
fujimi.nagano.jp
hakuba.nagano.jp
hara.nagano.jp
hiraya.nagano.jp
iida.nagano.jp
iijima.nagano.jp
iiyama.nagano.jp
iizuna.nagano.jp
ikeda.nagano.jp
ikusaka.nagano.jp
ina.nagano.jp
karuizawa.nagano.jp
kawakami.nagano.jp
kiso.nagano.jp
kisofukushima.nagano.jp
kitaaiki.nagano.jp
komagane.nagano.jp
komoro.nagano.jp
matsukawa.nagano.jp
matsumoto.nagano.jp
miasa.nagano.jp
minamiaiki.nagano.jp
minamimaki.nagano.jp
minamiminowa.nagano.jp
minowa.nagano.jp
miyada.nagano.jp
miyota.nagano.jp
mochizuki.nagano.jp
nagano.nagano.jp
nagawa.nagano.jp
nagiso.nagano.jp
nakagawa.nagano.jp
nakano.nagano.jp
nozawaonsen.nagano.jp
obuse.nagano.jp
ogawa.nagano.jp
okaya.nagano.jp
omachi.nagano.jp
omi.nagano.jp
ookuwa.nagano.jp
ooshika.nagano.jp
otaki.nagano.jp
otari.nagano.jp
sakae.nagano.jp
sakaki.nagano.jp
saku.nagano.jp
sakuho.nagano.jp
shimosuwa.nagano.jp
shinanomachi.nagano.jp
shiojiri.nagano.jp
suwa.nagano.jp
suzaka.nagano.jp
takagi.nagano.jp
takamori.nagano.jp
takayama.nagano.jp
tateshina.nagano.jp
tatsuno.nagano.jp
togakushi.nagano.jp
togura.nagano.jp
tomi.nagano.jp
ueda.nagano.jp
wada.nagano.jp
yamagata.nagano.jp
yamanouchi.nagano.jp
yasaka.nagano.jp
yasuoka.nagano.jp
chijiwa.nagasaki.jp
futsu.nagasaki.jp
goto.nagasaki.jp
hasami.nagasaki.jp
hirado.nagasaki.jp
iki.nagasaki.jp
isahaya.nagasaki.jp
kawatana.nagasaki.jp
kuchinotsu.nagasaki.jp
matsuura.nagasaki.jp
nagasaki.nagasaki.jp
obama.nagasaki.jp
omura.nagasaki.jp
oseto.nagasaki.jp
saikai.nagasaki.jp
sasebo.nagasaki.jp
seihi.nagasaki.jp
shimabara.nagasaki.jp
shinkamigoto.nagasaki.jp
togitsu.nagasaki.jp
tsushima.nagasaki.jp
unzen.nagasaki.jp
ando.nara.jp
gose.nara.jp
heguri.nara.jp
higashiyoshino.nara.jp
ikaruga.nara.jp
ikoma.nara.jp
kamikitayama.nara.jp
kanmaki.nara.jp
kashiba.nara.jp
kashihara.nara.jp
katsuragi.nara.jp
kawai.nara.jp
kawakami.nara.jp
kawanishi.nara.jp
koryo.nara.jp
kurotaki.nara.jp
mitsue.nara.jp
miyake.nara.jp
nara.nara.jp
nosegawa.nara.jp
oji.nara.jp
ouda.nara.jp
oyodo.nara.jp
sakurai.nara.jp
sango.nara.jp
shimoichi.nara.jp
shimokitayama.nara.jp
shinjo.nara.jp
soni.nara.jp
takatori.nara.jp
tawaramoto.nara.jp
tenkawa.nara.jp
tenri.nara.jp
uda.nara.jp
yamatokoriyama.nara.jp
yamatotakada.nara.jp
yamazoe.nara.jp
yoshino.nara.jp
aga.niigata.jp
agano.niigata.jp
gosen.niigata.jp
itoigawa.niigata.jp
izumozaki.niigata.jp
joetsu.niigata.jp
kamo.niigata.jp
kariwa.niigata.jp
kashiwazaki.niigata.jp
minamiuonuma.niigata.jp
mitsuke.niigata.jp
muika.niigata.jp
murakami.niigata.jp
myoko.niigata.jp
nagaoka.niigata.jp
niigata.niigata.jp
ojiya.niigata.jp
omi.niigata.jp
sado.niigata.jp
sanjo.niigata.jp
seiro.niigata.jp
seirou.niigata.jp
sekikawa.niigata.jp
shibata.niigata.jp
tagami.niigata.jp
tainai.niigata.jp
tochio.niigata.jp
tokamachi.niigata.jp
tsubame.niigata.jp
tsunan.niigata.jp
uonuma.niigata.jp
yahiko.niigata.jp
yoita.niigata.jp
yuzawa.niigata.jp
beppu.oita.jp
bungoono.oita.jp
bungotakada.oita.jp
hasama.oita.jp
hiji.oita.jp
himeshima.oita.jp
hita.oita.jp
kamitsue.oita.jp
kokonoe.oita.jp
kuju.oita.jp
kunisaki.oita.jp
kusu.oita.jp
oita.oita.jp
saiki.oita.jp
taketa.oita.jp
tsukumi.oita.jp
usa.oita.jp
usuki.oita.jp
yufu.oita.jp
akaiwa.okayama.jp
asakuchi.okayama.jp
bizen.okayama.jp
hayashima.okayama.jp
ibara.okayama.jp
kagamino.okayama.jp
kasaoka.okayama.jp
kibichuo.okayama.jp
kumenan.okayama.jp
kurashiki.okayama.jp
maniwa.okayama.jp
misaki.okayama.jp
nagi.okayama.jp
niimi.okayama.jp
nishiawakura.okayama.jp
okayama.okayama.jp
satosho.okayama.jp
setouchi.okayama.jp
shinjo.okayama.jp
shoo.okayama.jp
soja.okayama.jp
takahashi.okayama.jp
tamano.okayama.jp
tsuyama.okayama.jp
wake.okayama.jp
yakage.okayama.jp
aguni.okinawa.jp
ginowan.okinawa.jp
ginoza.okinawa.jp
gushikami.okinawa.jp
haebaru.okinawa.jp
higashi.okinawa.jp
hirara.okinawa.jp
iheya.okinawa.jp
ishigaki.okinawa.jp
ishikawa.okinawa.jp
itoman.okinawa.jp
izena.okinawa.jp
kadena.okinawa.jp
kin.okinawa.jp
kitadaito.okinawa.jp
kitanakagusuku.okinawa.jp
kumejima.okinawa.jp
kunigami.okinawa.jp
minamidaito.okinawa.jp
motobu.okinawa.jp
nago.okinawa.jp
naha.okinawa.jp
nakagusuku.okinawa.jp
nakijin.okinawa.jp
nanjo.okinawa.jp
nishihara.okinawa.jp
ogimi.okinawa.jp
okinawa.okinawa.jp
onna.okinawa.jp
shimoji.okinawa.jp
taketomi.okinawa.jp
tarama.okinawa.jp
tokashiki.okinawa.jp
tomigusuku.okinawa.jp
tonaki.okinawa.jp
urasoe.okinawa.jp
uruma.okinawa.jp
yaese.okinawa.jp
yomitan.okinawa.jp
yonabaru.okinawa.jp
yonaguni.okinawa.jp
zamami.okinawa.jp
abeno.osaka.jp
chihayaakasaka.osaka.jp
chuo.osaka.jp
daito.osaka.jp
fujiidera.osaka.jp
habikino.osaka.jp
hannan.osaka.jp
higashiosaka.osaka.jp
higashisumiyoshi.osaka.jp
higashiyodogawa.osaka.jp
hirakata.osaka.jp
ibaraki.osaka.jp
ikeda.osaka.jp
izumi.osaka.jp
izumiotsu.osaka.jp
izumisano.osaka.jp
kadoma.osaka.jp
kaizuka.osaka.jp
kanan.osaka.jp
kashiwara.osaka.jp
katano.osaka.jp
kawachinagano.osaka.jp
kishiwada.osaka.jp
kita.osaka.jp
kumatori.osaka.jp
matsubara.osaka.jp
minato.osaka.jp
minoh.osaka.jp
misaki.osaka.jp
moriguchi.osaka.jp
neyagawa.osaka.jp
nishi.osaka.jp
nose.osaka.jp
osakasayama.osaka.jp
sakai.osaka.jp
sayama.osaka.jp
sennan.osaka.jp
settsu.osaka.jp
shijonawate.osaka.jp
shimamoto.osaka.jp
suita.osaka.jp
tadaoka.osaka.jp
taishi.osaka.jp
tajiri.osaka.jp
takaishi.osaka.jp
takatsuki.osaka.jp
tondabayashi.osaka.jp
toyonaka.osaka.jp
toyono.osaka.jp
yao.osaka.jp
ariake.saga.jp
arita.saga.jp
fukudomi.saga.jp
genkai.saga.jp
hamatama.saga.jp
hizen.saga.jp
imari.saga.jp
kamimine.saga.jp
kanzaki.saga.jp
karatsu.saga.jp
kashima.saga.jp
kitagata.saga.jp
kitahata.saga.jp
kiyama.saga.jp
kouhoku.saga.jp
kyuragi.saga.jp
nishiarita.saga.jp
ogi.saga.jp
omachi.saga.jp
ouchi.saga.jp
saga.saga.jp
shiroishi.saga.jp
taku.saga.jp
tara.saga.jp
tosu.saga.jp
yoshinogari.saga.jp
arakawa.saitama.jp
asaka.saitama.jp
chichibu.saitama.jp
fujimi.saitama.jp
fujimino.saitama.jp
fukaya.saitama.jp
hanno.saitama.jp
hanyu.saitama.jp
hasuda.saitama.jp
hatogaya.saitama.jp
hatoyama.saitama.jp
hidaka.saitama.jp
higashichichibu.saitama.jp
higashimatsuyama.saitama.jp
honjo.saitama.jp
ina.saitama.jp
iruma.saitama.jp
iwatsuki.saitama.jp
kamiizumi.saitama.jp
kamikawa.saitama.jp
kamisato.saitama.jp
kasukabe.saitama.jp
kawagoe.saitama.jp
kawaguchi.saitama.jp
kawajima.saitama.jp
kazo.saitama.jp
kitamoto.saitama.jp
koshigaya.saitama.jp
kounosu.saitama.jp
kuki.saitama.jp
kumagaya.saitama.jp
matsubushi.saitama.jp
minano.saitama.jp
misato.saitama.jp
miyashiro.saitama.jp
miyoshi.saitama.jp
moroyama.saitama.jp
nagatoro.saitama.jp
namegawa.saitama.jp
niiza.saitama.jp
ogano.saitama.jp
ogawa.saitama.jp
ogose.saitama.jp
okegawa.saitama.jp
omiya.saitama.jp
otaki.saitama.jp
ranzan.saitama.jp
ryokami.saitama.jp
saitama.saitama.jp
sakado.saitama.jp
satte.saitama.jp
sayama.saitama.jp
shiki.saitama.jp
shiraoka.saitama.jp
soka.saitama.jp
sugito.saitama.jp
toda.saitama.jp
tokigawa.saitama.jp
tokorozawa.saitama.jp
tsurugashima.saitama.jp
urawa.saitama.jp
warabi.saitama.jp
yashio.saitama.jp
yokoze.saitama.jp
yono.saitama.jp
yorii.saitama.jp
yoshida.saitama.jp
yoshikawa.saitama.jp
yoshimi.saitama.jp
aisho.shiga.jp
gamo.shiga.jp
higashiomi.shiga.jp
hikone.shiga.jp
koka.shiga.jp
konan.shiga.jp
kosei.shiga.jp
koto.shiga.jp
kusatsu.shiga.jp
maibara.shiga.jp
moriyama.shiga.jp
nagahama.shiga.jp
nishiazai.shiga.jp
notogawa.shiga.jp
omihachiman.shiga.jp
otsu.shiga.jp
ritto.shiga.jp
ryuoh.shiga.jp
takashima.shiga.jp
takatsuki.shiga.jp
torahime.shiga.jp
toyosato.shiga.jp
yasu.shiga.jp
akagi.shimane.jp
ama.shimane.jp
gotsu.shimane.jp
hamada.shimane.jp
higashiizumo.shimane.jp
hikawa.shimane.jp
hikimi.shimane.jp
izumo.shimane.jp
kakinoki.shimane.jp
masuda.shimane.jp
matsue.shimane.jp
misato.shimane.jp
nishinoshima.shimane.jp
ohda.shimane.jp
okinoshima.shimane.jp
okuizumo.shimane.jp
shimane.shimane.jp
tamayu.shimane.jp
tsuwano.shimane.jp
unnan.shimane.jp
yakumo.shimane.jp
yasugi.shimane.jp
yatsuka.shimane.jp
arai.shizuoka.jp
atami.shizuoka.jp
fuji.shizuoka.jp
fujieda.shizuoka.jp
fujikawa.shizuoka.jp
fujinomiya.shizuoka.jp
fukuroi.shizuoka.jp
gotemba.shizuoka.jp
haibara.shizuoka.jp
hamamatsu.shizuoka.jp
higashiizu.shizuoka.jp
ito.shizuoka.jp
iwata.shizuoka.jp
izu.shizuoka.jp
izunokuni.shizuoka.jp
kakegawa.shizuoka.jp
kannami.shizuoka.jp
kawanehon.shizuoka.jp
kawazu.shizuoka.jp
kikugawa.shizuoka.jp
kosai.shizuoka.jp
makinohara.shizuoka.jp
matsuzaki.shizuoka.jp
minamiizu.shizuoka.jp
mishima.shizuoka.jp
morimachi.shizuoka.jp
nishiizu.shizuoka.jp
numazu.shizuoka.jp
omaezaki.shizuoka.jp
shimada.shizuoka.jp
shimizu.shizuoka.jp
shimoda.shizuoka.jp
shizuoka.shizuoka.jp
susono.shizuoka.jp
yaizu.shizuoka.jp
yoshida.shizuoka.jp
ashikaga.tochigi.jp
bato.tochigi.jp
haga.tochigi.jp
ichikai.tochigi.jp
iwafune.tochigi.jp
kaminokawa.tochigi.jp
kanuma.tochigi.jp
karasuyama.tochigi.jp
kuroiso.tochigi.jp
mashiko.tochigi.jp
mibu.tochigi.jp
moka.tochigi.jp
motegi.tochigi.jp
nasu.tochigi.jp
nasushiobara.tochigi.jp
nikko.tochigi.jp
nishikata.tochigi.jp
nogi.tochigi.jp
ohira.tochigi.jp
ohtawara.tochigi.jp
oyama.tochigi.jp
sakura.tochigi.jp
sano.tochigi.jp
shimotsuke.tochigi.jp
shioya.tochigi.jp
takanezawa.tochigi.jp
tochigi.tochigi.jp
tsuga.tochigi.jp
ujiie.tochigi.jp
utsunomiya.tochigi.jp
yaita.tochigi.jp
aizumi.tokushima.jp
anan.tokushima.jp
ichiba.tokushima.jp
itano.tokushima.jp
kainan.tokushima.jp
komatsushima.tokushima.jp
matsushige.tokushima.jp
mima.tokushima.jp
minami.tokushima.jp
miyoshi.tokushima.jp
mugi.tokushima.jp
nakagawa.tokushima.jp
naruto.tokushima.jp
sanagochi.tokushima.jp
shishikui.tokushima.jp
tokushima.tokushima.jp
wajiki.tokushima.jp
adachi.tokyo.jp
akiruno.tokyo.jp
akishima.tokyo.jp
aogashima.tokyo.jp
arakawa.tokyo.jp
bunkyo.tokyo.jp
chiyoda.tokyo.jp
chofu.tokyo.jp
chuo.tokyo.jp
edogawa.tokyo.jp
fuchu.tokyo.jp
fussa.tokyo.jp
hachijo.tokyo.jp
hachioji.tokyo.jp
hamura.tokyo.jp
higashikurume.tokyo.jp
higashimurayama.tokyo.jp
higashiyamato.tokyo.jp
hino.tokyo.jp
hinode.tokyo.jp
hinohara.tokyo.jp
inagi.tokyo.jp
itabashi.tokyo.jp
katsushika.tokyo.jp
kita.tokyo.jp
kiyose.tokyo.jp
kodaira.tokyo.jp
koganei.tokyo.jp
kokubunji.tokyo.jp
komae.tokyo.jp
koto.tokyo.jp
kouzushima.tokyo.jp
kunitachi.tokyo.jp
machida.tokyo.jp
meguro.tokyo.jp
minato.tokyo.jp
mitaka.tokyo.jp
mizuho.tokyo.jp
musashimurayama.tokyo.jp
musashino.tokyo.jp
nakano.tokyo.jp
nerima.tokyo.jp
ogasawara.tokyo.jp
okutama.tokyo.jp
ome.tokyo.jp
oshima.tokyo.jp
ota.tokyo.jp
setagaya.tokyo.jp
shibuya.tokyo.jp
shinagawa.tokyo.jp
shinjuku.tokyo.jp
suginami.tokyo.jp
sumida.tokyo.jp
tachikawa.tokyo.jp
taito.tokyo.jp
tama.tokyo.jp
toshima.tokyo.jp
chizu.tottori.jp
hino.tottori.jp
kawahara.tottori.jp
koge.tottori.jp
kotoura.tottori.jp
misasa.tottori.jp
nanbu.tottori.jp
nichinan.tottori.jp
sakaiminato.tottori.jp
tottori.tottori.jp
wakasa.tottori.jp
yazu.tottori.jp
yonago.tottori.jp
asahi.toyama.jp
fuchu.toyama.jp
fukumitsu.toyama.jp
funahashi.toyama.jp
himi.toyama.jp
imizu.toyama.jp
inami.toyama.jp
johana.toyama.jp
kamiichi.toyama.jp
kurobe.toyama.jp
nakaniikawa.toyama.jp
namerikawa.toyama.jp
nanto.toyama.jp
nyuzen.toyama.jp
oyabe.toyama.jp
taira.toyama.jp
takaoka.toyama.jp
tateyama.toyama.jp
toga.toyama.jp
tonami.toyama.jp
toyama.toyama.jp
unazuki.toyama.jp
uozu.toyama.jp
yamada.toyama.jp
arida.wakayama.jp
aridagawa.wakayama.jp
gobo.wakayama.jp
hashimoto.wakayama.jp
hidaka.wakayama.jp
hirogawa.wakayama.jp
inami.wakayama.jp
iwade.wakayama.jp
kainan.wakayama.jp
kamitonda.wakayama.jp
katsuragi.wakayama.jp
kimino.wakayama.jp
kinokawa.wakayama.jp
kitayama.wakayama.jp
koya.wakayama.jp
koza.wakayama.jp
kozagawa.wakayama.jp
kudoyama.wakayama.jp
kushimoto.wakayama.jp
mihama.wakayama.jp
misato.wakayama.jp
nachikatsuura.wakayama.jp
shingu.wakayama.jp
shirahama.wakayama.jp
taiji.wakayama.jp
tanabe.wakayama.jp
wakayama.wakayama.jp
yuasa.wakayama.jp
yura.wakayama.jp
asahi.yamagata.jp
funagata.yamagata.jp
higashine.yamagata.jp
iide.yamagata.jp
kahoku.yamagata.jp
kaminoyama.yamagata.jp
kaneyama.yamagata.jp
kawanishi.yamagata.jp
mamurogawa.yamagata.jp
mikawa.yamagata.jp
murayama.yamagata.jp
nagai.yamagata.jp
nakayama.yamagata.jp
nanyo.yamagata.jp
nishikawa.yamagata.jp
obanazawa.yamagata.jp
oe.yamagata.jp
oguni.yamagata.jp
ohkura.yamagata.jp
oishida.yamagata.jp
sagae.yamagata.jp
sakata.yamagata.jp
sakegawa.yamagata.jp
shinjo.yamagata.jp
shirataka.yamagata.jp
shonai.yamagata.jp
takahata.yamagata.jp
tendo.yamagata.jp
tozawa.yamagata.jp
tsuruoka.yamagata.jp
yamagata.yamagata.jp
yamanobe.yamagata.jp
yonezawa.yamagata.jp
yuza.yamagata.jp
abu.yamaguchi.jp
hagi.yamaguchi.jp
hikari.yamaguchi.jp
hofu.yamaguchi.jp
iwakuni.yamaguchi.jp
kudamatsu.yamaguchi.jp
mitou.yamaguchi.jp
nagato.yamaguchi.jp
oshima.yamaguchi.jp
shimonoseki.yamaguchi.jp
shunan.yamaguchi.jp
tabuse.yamaguchi.jp
tokuyama.yamaguchi.jp
toyota.yamaguchi.jp
ube.yamaguchi.jp
yuu.yamaguchi.jp
chuo.yamanashi.jp
doshi.yamanashi.jp
fuefuki.yamanashi.jp
fujikawa.yamanashi.jp
fujikawaguchiko.yamanashi.jp
fujiyoshida.yamanashi.jp
hayakawa.yamanashi.jp
hokuto.yamanashi.jp
ichikawamisato.yamanashi.jp
kai.yamanashi.jp
kofu.yamanashi.jp
koshu.yamanashi.jp
kosuge.yamanashi.jp
minami-alps.yamanashi.jp
minobu.yamanashi.jp
nakamichi.yamanashi.jp
nanbu.yamanashi.jp
narusawa.yamanashi.jp
nirasaki.yamanashi.jp
nishikatsura.yamanashi.jp
oshino.yamanashi.jp
otsuki.yamanashi.jp
showa.yamanashi.jp
tabayama.yamanashi.jp
tsuru.yamanashi.jp
uenohara.yamanashi.jp
yamanakako.yamanashi.jp
yamanashi.yamanashi.jp
ke
ac.ke
co.ke
go.ke
info.ke
me.ke
mobi.ke
ne.ke
or.ke
sc.ke
kg
com.kg
edu.kg
gov.kg
mil.kg
net.kg
org.kg
kh
com.kh
edu.kh
gov.kh
net.kh
org.kh
ki
biz.ki
com.ki
edu.ki
gov.ki
info.ki
net.ki
org.ki
km
ass.km
com.km
edu.km
gov.km
mil.km
nom.km
org.km
prd.km
tm.km
asso.km
coop.km
gouv.km
medecin.km
notaires.km
pharmaciens.km
presse.km
veterinaire.km
kn
edu.kn
gov.kn
net.kn
org.kn
kp
com.kp
edu.kp
gov.kp
org.kp
rep.kp
tra.kp
kr
ac.kr
ai.kr
co.kr
es.kr
go.kr
hs.kr
io.kr
it.kr
kg.kr
me.kr
mil.kr
ms.kr
ne.kr
or.kr
pe.kr
re.kr
sc.kr
busan.kr
chungbuk.kr
chungnam.kr
daegu.kr
daejeon.kr
gangwon.kr
gwangju.kr
gyeongbuk.kr
gyeonggi.kr
gyeongnam.kr
incheon.kr
jeju.kr
jeonbuk.kr
jeonnam.kr
seoul.kr
ulsan.kr
kw
com.kw
edu.kw
emb.kw
gov.kw
ind.kw
net.kw
org.kw
ky
com.ky
edu.ky
net.ky
org.ky
kz
com.kz
edu.kz
gov.kz
mil.kz
net.kz
org.kz
la
com.la
edu.la
gov.la
info.la
int.la
net.la
org.la
per.la
lb
com.lb
edu.lb
gov.lb
net.lb
org.lb
lc
co.lc
com.lc
edu.lc
gov.lc
net.lc
org.lc
li
lk
ac.lk
assn.lk
com.lk
edu.lk
gov.lk
grp.lk
hotel.lk
int.lk
ltd.lk
net.lk
ngo.lk
org.lk
sch.lk
soc.lk
web.lk
lr
com.lr
edu.lr
gov.lr
net.lr
org.lr
ls
ac.ls
biz.ls
co.ls
edu.ls
gov.ls
info.ls
net.ls
org.ls
sc.ls
lt
gov.lt
lu
lv
asn.lv
com.lv
conf.lv
edu.lv
gov.lv
id.lv
mil.lv
net.lv
org.lv
ly
com.ly
edu.ly
gov.ly
id.ly
med.ly
net.ly
org.ly
plc.ly
sch.ly
ma
ac.ma
co.ma
gov.ma
net.ma
org.ma
press.ma
mc
asso.mc
tm.mc
md
me
ac.me
co.me
edu.me
gov.me
its.me
net.me
org.me
priv.me
mg
co.mg
com.mg
edu.mg
gov.mg
mil.mg
nom.mg
org.mg
prd.mg
mh
mil
mk
com.mk
edu.mk
gov.mk
inf.mk
name.mk
net.mk
org.mk
ml
ac.ml
art.ml
asso.ml
com.ml
edu.ml
gouv.ml
gov.ml
info.ml
inst.ml
net.ml
org.ml
pr.ml
presse.ml
*.mm
mn
edu.mn
gov.mn
org.mn
mo
com.mo
edu.mo
gov.mo
net.mo
org.mo
mobi
mp
mq
mr
gov.mr
ms
com.ms
edu.ms
gov.ms
net.ms
org.ms
mt
com.mt
edu.mt
net.mt
org.mt
mu
ac.mu
co.mu
com.mu
gov.mu
net.mu
or.mu
org.mu
museum
mv
aero.mv
biz.mv
com.mv
coop.mv
edu.mv
gov.mv
info.mv
int.mv
mil.mv
museum.mv
name.mv
net.mv
org.mv
pro.mv
mw
ac.mw
biz.mw
co.mw
com.mw
coop.mw
edu.mw
gov.mw
int.mw
net.mw
org.mw
mx
com.mx
edu.mx
gob.mx
net.mx
org.mx
my
biz.my
com.my
edu.my
gov.my
mil.my
name.my
net.my
org.my
mz
ac.mz
adv.mz
co.mz
edu.mz
gov.mz
mil.mz
net.mz
org.mz
na
alt.na
co.na
com.na
gov.na
net.na
org.na
name
nc
asso.nc
nom.nc
ne
net
nf
arts.nf
com.nf
firm.nf
info.nf
net.nf
other.nf
per.nf
rec.nf
store.nf
web.nf
ng
com.ng
edu.ng
gov.ng
i.ng
mil.ng
mobi.ng
name.ng
net.ng
org.ng
sch.ng
ni
ac.ni
biz.ni
co.ni
com.ni
edu.ni
gob.ni
in.ni
info.ni
int.ni
mil.ni
net.ni
nom.ni
org.ni
web.ni
nl
no
fhs.no
folkebibl.no
fylkesbibl.no
gielda.no
herad.no
idrett.no
kommune.no
museum.no
priv.no
suohkan.no
tjielte.no
uenorge.no
vgs.no
dep.no
mil.no
stat.no
aa.no
ah.no
bu.no
fm.no
hl.no
hm.no
jan-mayen.no
mr.no
nl.no
nt.no
of.no
ol.no
oslo.no
rl.no
sf.no
st.no
svalbard.no
tm.no
tr.no
va.no
vf.no
gs.aa.no
gs.ah.no
gs.bu.no
gs.fm.no
gs.hl.no
gs.hm.no
gs.jan-mayen.no
gs.mr.no
gs.nl.no
gs.nt.no
gs.of.no
gs.ol.no
gs.oslo.no
gs.rl.no
gs.sf.no
gs.st.no
gs.svalbard.no
gs.tm.no
gs.tr.no
gs.va.no
gs.vf.no
akrehamn.no
\xE5krehamn.no
algard.no
\xE5lg\xE5rd.no
arna.no
bronnoysund.no
br\xF8nn\xF8ysund.no
brumunddal.no
bryne.no
drobak.no
dr\xF8bak.no
egersund.no
fetsund.no
floro.no
flor\xF8.no
fredrikstad.no
hokksund.no
honefoss.no
h\xF8nefoss.no
jessheim.no
jorpeland.no
j\xF8rpeland.no
kirkenes.no
kopervik.no
krokstadelva.no
langevag.no
langev\xE5g.no
leirvik.no
mjondalen.no
mj\xF8ndalen.no
mo-i-rana.no
mosjoen.no
mosj\xF8en.no
nesoddtangen.no
orkanger.no
osoyro.no
os\xF8yro.no
raholt.no
r\xE5holt.no
sandnessjoen.no
sandnessj\xF8en.no
skedsmokorset.no
slattum.no
spjelkavik.no
stathelle.no
stavern.no
stjordalshalsen.no
stj\xF8rdalshalsen.no
tananger.no
tranby.no
vossevangen.no
aarborte.no
aejrie.no
afjord.no
\xE5fjord.no
agdenes.no
nes.akershus.no
aknoluokta.no
\xE1k\u014Boluokta.no
al.no
\xE5l.no
alaheadju.no
\xE1laheadju.no
alesund.no
\xE5lesund.no
alstahaug.no
alta.no
\xE1lt\xE1.no
alvdal.no
amli.no
\xE5mli.no
amot.no
\xE5mot.no
andasuolo.no
andebu.no
andoy.no
and\xF8y.no
ardal.no
\xE5rdal.no
aremark.no
arendal.no
\xE5s.no
aseral.no
\xE5seral.no
asker.no
askim.no
askoy.no
ask\xF8y.no
askvoll.no
asnes.no
\xE5snes.no
audnedal.no
aukra.no
aure.no
aurland.no
aurskog-holand.no
aurskog-h\xF8land.no
austevoll.no
austrheim.no
averoy.no
aver\xF8y.no
badaddja.no
b\xE5d\xE5ddj\xE5.no
b\xE6rum.no
bahcavuotna.no
b\xE1hcavuotna.no
bahccavuotna.no
b\xE1hccavuotna.no
baidar.no
b\xE1id\xE1r.no
bajddar.no
b\xE1jddar.no
balat.no
b\xE1l\xE1t.no
balestrand.no
ballangen.no
balsfjord.no
bamble.no
bardu.no
barum.no
batsfjord.no
b\xE5tsfjord.no
bearalvahki.no
bearalv\xE1hki.no
beardu.no
beiarn.no
berg.no
bergen.no
berlevag.no
berlev\xE5g.no
bievat.no
biev\xE1t.no
bindal.no
birkenes.no
bjerkreim.no
bjugn.no
bodo.no
bod\xF8.no
bokn.no
bomlo.no
b\xF8mlo.no
bremanger.no
bronnoy.no
br\xF8nn\xF8y.no
budejju.no
nes.buskerud.no
bygland.no
bykle.no
cahcesuolo.no
\u010D\xE1hcesuolo.no
davvenjarga.no
davvenj\xE1rga.no
davvesiida.no
deatnu.no
dielddanuorri.no
divtasvuodna.no
divttasvuotna.no
donna.no
d\xF8nna.no
dovre.no
drammen.no
drangedal.no
dyroy.no
dyr\xF8y.no
eid.no
eidfjord.no
eidsberg.no
eidskog.no
eidsvoll.no
eigersund.no
elverum.no
enebakk.no
engerdal.no
etne.no
etnedal.no
evenassi.no
even\xE1\u0161\u0161i.no
evenes.no
evje-og-hornnes.no
farsund.no
fauske.no
fedje.no
fet.no
finnoy.no
finn\xF8y.no
fitjar.no
fjaler.no
fjell.no
fla.no
fl\xE5.no
flakstad.no
flatanger.no
flekkefjord.no
flesberg.no
flora.no
folldal.no
forde.no
f\xF8rde.no
forsand.no
fosnes.no
fr\xE6na.no
frana.no
frogn.no
froland.no
frosta.no
froya.no
fr\xF8ya.no
fuoisku.no
fuossko.no
fusa.no
fyresdal.no
gaivuotna.no
g\xE1ivuotna.no
galsa.no
g\xE1ls\xE1.no
gamvik.no
gangaviika.no
g\xE1\u014Bgaviika.no
gaular.no
gausdal.no
giehtavuoatna.no
gildeskal.no
gildesk\xE5l.no
giske.no
gjemnes.no
gjerdrum.no
gjerstad.no
gjesdal.no
gjovik.no
gj\xF8vik.no
gloppen.no
gol.no
gran.no
grane.no
granvin.no
gratangen.no
grimstad.no
grong.no
grue.no
gulen.no
guovdageaidnu.no
ha.no
h\xE5.no
habmer.no
h\xE1bmer.no
hadsel.no
h\xE6gebostad.no
hagebostad.no
halden.no
halsa.no
hamar.no
hamaroy.no
hamar\xF8y.no
hammarfeasta.no
h\xE1mm\xE1rfeasta.no
hammerfest.no
hapmir.no
h\xE1pmir.no
haram.no
hareid.no
harstad.no
hasvik.no
hattfjelldal.no
haugesund.no
os.hedmark.no
valer.hedmark.no
v\xE5ler.hedmark.no
hemne.no
hemnes.no
hemsedal.no
hitra.no
hjartdal.no
hjelmeland.no
hobol.no
hob\xF8l.no
hof.no
hol.no
hole.no
holmestrand.no
holtalen.no
holt\xE5len.no
os.hordaland.no
hornindal.no
horten.no
hoyanger.no
h\xF8yanger.no
hoylandet.no
h\xF8ylandet.no
hurdal.no
hurum.no
hvaler.no
hyllestad.no
ibestad.no
inderoy.no
inder\xF8y.no
iveland.no
ivgu.no
jevnaker.no
jolster.no
j\xF8lster.no
jondal.no
kafjord.no
k\xE5fjord.no
karasjohka.no
k\xE1r\xE1\u0161johka.no
karasjok.no
karlsoy.no
karls\xF8y.no
karmoy.no
karm\xF8y.no
kautokeino.no
klabu.no
kl\xE6bu.no
klepp.no
kongsberg.no
kongsvinger.no
kraanghke.no
kr\xE5anghke.no
kragero.no
krager\xF8.no
kristiansand.no
kristiansund.no
krodsherad.no
kr\xF8dsherad.no
kv\xE6fjord.no
kv\xE6nangen.no
kvafjord.no
kvalsund.no
kvam.no
kvanangen.no
kvinesdal.no
kvinnherad.no
kviteseid.no
kvitsoy.no
kvits\xF8y.no
laakesvuemie.no
l\xE6rdal.no
lahppi.no
l\xE1hppi.no
lardal.no
larvik.no
lavagis.no
lavangen.no
leangaviika.no
lea\u014Bgaviika.no
lebesby.no
leikanger.no
leirfjord.no
leka.no
leksvik.no
lenvik.no
lerdal.no
lesja.no
levanger.no
lier.no
lierne.no
lillehammer.no
lillesand.no
lindas.no
lind\xE5s.no
lindesnes.no
loabat.no
loab\xE1t.no
lodingen.no
l\xF8dingen.no
lom.no
loppa.no
lorenskog.no
l\xF8renskog.no
loten.no
l\xF8ten.no
lund.no
lunner.no
luroy.no
lur\xF8y.no
luster.no
lyngdal.no
lyngen.no
malatvuopmi.no
m\xE1latvuopmi.no
malselv.no
m\xE5lselv.no
malvik.no
mandal.no
marker.no
marnardal.no
masfjorden.no
masoy.no
m\xE5s\xF8y.no
matta-varjjat.no
m\xE1tta-v\xE1rjjat.no
meland.no
meldal.no
melhus.no
meloy.no
mel\xF8y.no
meraker.no
mer\xE5ker.no
midsund.no
midtre-gauldal.no
moareke.no
mo\xE5reke.no
modalen.no
modum.no
molde.no
heroy.more-og-romsdal.no
sande.more-og-romsdal.no
her\xF8y.m\xF8re-og-romsdal.no
sande.m\xF8re-og-romsdal.no
moskenes.no
moss.no
muosat.no
muos\xE1t.no
naamesjevuemie.no
n\xE5\xE5mesjevuemie.no
n\xE6r\xF8y.no
namdalseid.no
namsos.no
namsskogan.no
nannestad.no
naroy.no
narviika.no
narvik.no
naustdal.no
navuotna.no
n\xE1vuotna.no
nedre-eiker.no
nesna.no
nesodden.no
nesseby.no
nesset.no
nissedal.no
nittedal.no
nord-aurdal.no
nord-fron.no
nord-odal.no
norddal.no
nordkapp.no
bo.nordland.no
b\xF8.nordland.no
heroy.nordland.no
her\xF8y.nordland.no
nordre-land.no
nordreisa.no
nore-og-uvdal.no
notodden.no
notteroy.no
n\xF8tter\xF8y.no
odda.no
oksnes.no
\xF8ksnes.no
omasvuotna.no
oppdal.no
oppegard.no
oppeg\xE5rd.no
orkdal.no
orland.no
\xF8rland.no
orskog.no
\xF8rskog.no
orsta.no
\xF8rsta.no
osen.no
osteroy.no
oster\xF8y.no
valer.ostfold.no
v\xE5ler.\xF8stfold.no
ostre-toten.no
\xF8stre-toten.no
overhalla.no
ovre-eiker.no
\xF8vre-eiker.no
oyer.no
\xF8yer.no
oygarden.no
\xF8ygarden.no
oystre-slidre.no
\xF8ystre-slidre.no
porsanger.no
porsangu.no
pors\xE1\u014Bgu.no
porsgrunn.no
rade.no
r\xE5de.no
radoy.no
rad\xF8y.no
r\xE6lingen.no
rahkkeravju.no
r\xE1hkker\xE1vju.no
raisa.no
r\xE1isa.no
rakkestad.no
ralingen.no
rana.no
randaberg.no
rauma.no
re.no
rendalen.no
rennebu.no
rennesoy.no
rennes\xF8y.no
rindal.no
ringebu.no
ringerike.no
ringsaker.no
risor.no
ris\xF8r.no
rissa.no
roan.no
rodoy.no
r\xF8d\xF8y.no
rollag.no
romsa.no
romskog.no
r\xF8mskog.no
roros.no
r\xF8ros.no
rost.no
r\xF8st.no
royken.no
r\xF8yken.no
royrvik.no
r\xF8yrvik.no
ruovat.no
rygge.no
salangen.no
salat.no
s\xE1lat.no
s\xE1l\xE1t.no
saltdal.no
samnanger.no
sandefjord.no
sandnes.no
sandoy.no
sand\xF8y.no
sarpsborg.no
sauda.no
sauherad.no
sel.no
selbu.no
selje.no
seljord.no
siellak.no
sigdal.no
siljan.no
sirdal.no
skanit.no
sk\xE1nit.no
skanland.no
sk\xE5nland.no
skaun.no
skedsmo.no
ski.no
skien.no
skierva.no
skierv\xE1.no
skiptvet.no
skjak.no
skj\xE5k.no
skjervoy.no
skjerv\xF8y.no
skodje.no
smola.no
sm\xF8la.no
snaase.no
sn\xE5ase.no
snasa.no
sn\xE5sa.no
snillfjord.no
snoasa.no
sogndal.no
sogne.no
s\xF8gne.no
sokndal.no
sola.no
solund.no
somna.no
s\xF8mna.no
sondre-land.no
s\xF8ndre-land.no
songdalen.no
sor-aurdal.no
s\xF8r-aurdal.no
sor-fron.no
s\xF8r-fron.no
sor-odal.no
s\xF8r-odal.no
sor-varanger.no
s\xF8r-varanger.no
sorfold.no
s\xF8rfold.no
sorreisa.no
s\xF8rreisa.no
sortland.no
sorum.no
s\xF8rum.no
spydeberg.no
stange.no
stavanger.no
steigen.no
steinkjer.no
stjordal.no
stj\xF8rdal.no
stokke.no
stor-elvdal.no
stord.no
stordal.no
storfjord.no
strand.no
stranda.no
stryn.no
sula.no
suldal.no
sund.no
sunndal.no
surnadal.no
sveio.no
svelvik.no
sykkylven.no
tana.no
bo.telemark.no
b\xF8.telemark.no
time.no
tingvoll.no
tinn.no
tjeldsund.no
tjome.no
tj\xF8me.no
tokke.no
tolga.no
tonsberg.no
t\xF8nsberg.no
torsken.no
tr\xE6na.no
trana.no
tranoy.no
tran\xF8y.no
troandin.no
trogstad.no
tr\xF8gstad.no
tromsa.no
tromso.no
troms\xF8.no
trondheim.no
trysil.no
tvedestrand.no
tydal.no
tynset.no
tysfjord.no
tysnes.no
tysv\xE6r.no
tysvar.no
ullensaker.no
ullensvang.no
ulstein.no
ulvik.no
unjarga.no
unj\xE1rga.no
utsira.no
vaapste.no
vadso.no
vads\xF8.no
v\xE6r\xF8y.no
vaga.no
v\xE5g\xE5.no
vagan.no
v\xE5gan.no
vagsoy.no
v\xE5gs\xF8y.no
vaksdal.no
valle.no
vang.no
vanylven.no
vardo.no
vard\xF8.no
varggat.no
v\xE1rgg\xE1t.no
varoy.no
vefsn.no
vega.no
vegarshei.no
veg\xE5rshei.no
vennesla.no
verdal.no
verran.no
vestby.no
sande.vestfold.no
vestnes.no
vestre-slidre.no
vestre-toten.no
vestvagoy.no
vestv\xE5g\xF8y.no
vevelstad.no
vik.no
vikna.no
vindafjord.no
voagat.no
volda.no
voss.no
*.np
nr
biz.nr
com.nr
edu.nr
gov.nr
info.nr
net.nr
org.nr
nu
nz
ac.nz
co.nz
cri.nz
geek.nz
gen.nz
govt.nz
health.nz
iwi.nz
kiwi.nz
maori.nz
m\u0101ori.nz
mil.nz
net.nz
org.nz
parliament.nz
school.nz
om
co.om
com.om
edu.om
gov.om
med.om
museum.om
net.om
org.om
pro.om
onion
org
pa
abo.pa
ac.pa
com.pa
edu.pa
gob.pa
ing.pa
med.pa
net.pa
nom.pa
org.pa
sld.pa
pe
com.pe
edu.pe
gob.pe
mil.pe
net.pe
nom.pe
org.pe
pf
com.pf
edu.pf
org.pf
*.pg
ph
com.ph
edu.ph
gov.ph
i.ph
mil.ph
net.ph
ngo.ph
org.ph
pk
ac.pk
biz.pk
com.pk
edu.pk
fam.pk
gkp.pk
gob.pk
gog.pk
gok.pk
gop.pk
gos.pk
gov.pk
net.pk
org.pk
web.pk
pl
com.pl
net.pl
org.pl
agro.pl
aid.pl
atm.pl
auto.pl
biz.pl
edu.pl
gmina.pl
gsm.pl
info.pl
mail.pl
media.pl
miasta.pl
mil.pl
nieruchomosci.pl
nom.pl
pc.pl
powiat.pl
priv.pl
realestate.pl
rel.pl
sex.pl
shop.pl
sklep.pl
sos.pl
szkola.pl
targi.pl
tm.pl
tourism.pl
travel.pl
turystyka.pl
gov.pl
ap.gov.pl
griw.gov.pl
ic.gov.pl
is.gov.pl
kmpsp.gov.pl
konsulat.gov.pl
kppsp.gov.pl
kwp.gov.pl
kwpsp.gov.pl
mup.gov.pl
mw.gov.pl
oia.gov.pl
oirm.gov.pl
oke.gov.pl
oow.gov.pl
oschr.gov.pl
oum.gov.pl
pa.gov.pl
pinb.gov.pl
piw.gov.pl
po.gov.pl
pr.gov.pl
psp.gov.pl
psse.gov.pl
pup.gov.pl
rzgw.gov.pl
sa.gov.pl
sdn.gov.pl
sko.gov.pl
so.gov.pl
sr.gov.pl
starostwo.gov.pl
ug.gov.pl
ugim.gov.pl
um.gov.pl
umig.gov.pl
upow.gov.pl
uppo.gov.pl
us.gov.pl
uw.gov.pl
uzs.gov.pl
wif.gov.pl
wiih.gov.pl
winb.gov.pl
wios.gov.pl
witd.gov.pl
wiw.gov.pl
wkz.gov.pl
wsa.gov.pl
wskr.gov.pl
wsse.gov.pl
wuoz.gov.pl
wzmiuw.gov.pl
zp.gov.pl
zpisdn.gov.pl
augustow.pl
babia-gora.pl
bedzin.pl
beskidy.pl
bialowieza.pl
bialystok.pl
bielawa.pl
bieszczady.pl
boleslawiec.pl
bydgoszcz.pl
bytom.pl
cieszyn.pl
czeladz.pl
czest.pl
dlugoleka.pl
elblag.pl
elk.pl
glogow.pl
gniezno.pl
gorlice.pl
grajewo.pl
ilawa.pl
jaworzno.pl
jelenia-gora.pl
jgora.pl
kalisz.pl
karpacz.pl
kartuzy.pl
kaszuby.pl
katowice.pl
kazimierz-dolny.pl
kepno.pl
ketrzyn.pl
klodzko.pl
kobierzyce.pl
kolobrzeg.pl
konin.pl
konskowola.pl
kutno.pl
lapy.pl
lebork.pl
legnica.pl
lezajsk.pl
limanowa.pl
lomza.pl
lowicz.pl
lubin.pl
lukow.pl
malbork.pl
malopolska.pl
mazowsze.pl
mazury.pl
mielec.pl
mielno.pl
mragowo.pl
naklo.pl
nowaruda.pl
nysa.pl
olawa.pl
olecko.pl
olkusz.pl
olsztyn.pl
opoczno.pl
opole.pl
ostroda.pl
ostroleka.pl
ostrowiec.pl
ostrowwlkp.pl
pila.pl
pisz.pl
podhale.pl
podlasie.pl
polkowice.pl
pomorskie.pl
pomorze.pl
prochowice.pl
pruszkow.pl
przeworsk.pl
pulawy.pl
radom.pl
rawa-maz.pl
rybnik.pl
rzeszow.pl
sanok.pl
sejny.pl
skoczow.pl
slask.pl
slupsk.pl
sosnowiec.pl
stalowa-wola.pl
starachowice.pl
stargard.pl
suwalki.pl
swidnica.pl
swiebodzin.pl
swinoujscie.pl
szczecin.pl
szczytno.pl
tarnobrzeg.pl
tgory.pl
turek.pl
tychy.pl
ustka.pl
walbrzych.pl
warmia.pl
warszawa.pl
waw.pl
wegrow.pl
wielun.pl
wlocl.pl
wloclawek.pl
wodzislaw.pl
wolomin.pl
wroclaw.pl
zachpomor.pl
zagan.pl
zarow.pl
zgora.pl
zgorzelec.pl
pm
pn
co.pn
edu.pn
gov.pn
net.pn
org.pn
post
pr
ac.pr
biz.pr
com.pr
edu.pr
est.pr
gov.pr
info.pr
isla.pr
name.pr
net.pr
org.pr
pro.pr
prof.pr
pro
aaa.pro
aca.pro
acct.pro
avocat.pro
bar.pro
cpa.pro
eng.pro
jur.pro
law.pro
med.pro
recht.pro
ps
com.ps
edu.ps
gov.ps
net.ps
org.ps
plo.ps
sec.ps
pt
com.pt
edu.pt
gov.pt
int.pt
net.pt
nome.pt
org.pt
publ.pt
pw
gov.pw
py
com.py
coop.py
edu.py
gov.py
mil.py
net.py
org.py
qa
com.qa
edu.qa
gov.qa
mil.qa
name.qa
net.qa
org.qa
sch.qa
re
asso.re
com.re
ro
arts.ro
com.ro
firm.ro
info.ro
nom.ro
nt.ro
org.ro
rec.ro
store.ro
tm.ro
www.ro
rs
ac.rs
co.rs
edu.rs
gov.rs
in.rs
org.rs
ru
rw
ac.rw
co.rw
coop.rw
gov.rw
mil.rw
net.rw
org.rw
sa
com.sa
edu.sa
gov.sa
med.sa
net.sa
org.sa
pub.sa
sch.sa
sb
com.sb
edu.sb
gov.sb
net.sb
org.sb
sc
com.sc
edu.sc
gov.sc
net.sc
org.sc
sd
com.sd
edu.sd
gov.sd
info.sd
med.sd
net.sd
org.sd
tv.sd
se
a.se
ac.se
b.se
bd.se
brand.se
c.se
d.se
e.se
f.se
fh.se
fhsk.se
fhv.se
g.se
h.se
i.se
k.se
komforb.se
kommunalforbund.se
komvux.se
l.se
lanbib.se
m.se
n.se
naturbruksgymn.se
o.se
org.se
p.se
parti.se
pp.se
press.se
r.se
s.se
t.se
tm.se
u.se
w.se
x.se
y.se
z.se
sg
com.sg
edu.sg
gov.sg
net.sg
org.sg
sh
com.sh
gov.sh
mil.sh
net.sh
org.sh
si
sj
sk
org.sk
sl
com.sl
edu.sl
gov.sl
net.sl
org.sl
sm
sn
art.sn
com.sn
edu.sn
gouv.sn
org.sn
univ.sn
so
com.so
edu.so
gov.so
me.so
net.so
org.so
sr
ss
biz.ss
co.ss
com.ss
edu.ss
gov.ss
me.ss
net.ss
org.ss
sch.ss
st
co.st
com.st
consulado.st
edu.st
embaixada.st
mil.st
net.st
org.st
principe.st
saotome.st
store.st
su
sv
com.sv
edu.sv
gob.sv
org.sv
red.sv
sx
gov.sx
sy
com.sy
edu.sy
gov.sy
mil.sy
net.sy
org.sy
sz
ac.sz
co.sz
org.sz
tc
td
tel
tf
tg
th
ac.th
co.th
go.th
in.th
mi.th
net.th
or.th
tj
biz.tj
co.tj
com.tj
edu.tj
go.tj
gov.tj
int.tj
mil.tj
name.tj
net.tj
nic.tj
org.tj
test.tj
web.tj
tk
tl
gov.tl
tm
co.tm
com.tm
edu.tm
gov.tm
mil.tm
net.tm
nom.tm
org.tm
tn
com.tn
ens.tn
fin.tn
gov.tn
ind.tn
info.tn
intl.tn
mincom.tn
nat.tn
net.tn
org.tn
perso.tn
tourism.tn
to
com.to
edu.to
gov.to
mil.to
net.to
org.to
tr
av.tr
bbs.tr
bel.tr
biz.tr
com.tr
dr.tr
edu.tr
gen.tr
gov.tr
info.tr
k12.tr
kep.tr
mil.tr
name.tr
net.tr
org.tr
pol.tr
tel.tr
tsk.tr
tv.tr
web.tr
nc.tr
gov.nc.tr
tt
biz.tt
co.tt
com.tt
edu.tt
gov.tt
info.tt
mil.tt
name.tt
net.tt
org.tt
pro.tt
tv
tw
club.tw
com.tw
ebiz.tw
edu.tw
game.tw
gov.tw
idv.tw
mil.tw
net.tw
org.tw
tz
ac.tz
co.tz
go.tz
hotel.tz
info.tz
me.tz
mil.tz
mobi.tz
ne.tz
or.tz
sc.tz
tv.tz
ua
com.ua
edu.ua
gov.ua
in.ua
net.ua
org.ua
cherkassy.ua
cherkasy.ua
chernigov.ua
chernihiv.ua
chernivtsi.ua
chernovtsy.ua
ck.ua
cn.ua
cr.ua
crimea.ua
cv.ua
dn.ua
dnepropetrovsk.ua
dnipropetrovsk.ua
donetsk.ua
dp.ua
if.ua
ivano-frankivsk.ua
kh.ua
kharkiv.ua
kharkov.ua
kherson.ua
khmelnitskiy.ua
khmelnytskyi.ua
kiev.ua
kirovograd.ua
km.ua
kr.ua
kropyvnytskyi.ua
krym.ua
ks.ua
kv.ua
kyiv.ua
lg.ua
lt.ua
lugansk.ua
luhansk.ua
lutsk.ua
lv.ua
lviv.ua
mk.ua
mykolaiv.ua
nikolaev.ua
od.ua
odesa.ua
odessa.ua
pl.ua
poltava.ua
rivne.ua
rovno.ua
rv.ua
sb.ua
sebastopol.ua
sevastopol.ua
sm.ua
sumy.ua
te.ua
ternopil.ua
uz.ua
uzhgorod.ua
uzhhorod.ua
vinnica.ua
vinnytsia.ua
vn.ua
volyn.ua
yalta.ua
zakarpattia.ua
zaporizhzhe.ua
zaporizhzhia.ua
zhitomir.ua
zhytomyr.ua
zp.ua
zt.ua
ug
ac.ug
co.ug
com.ug
edu.ug
go.ug
gov.ug
mil.ug
ne.ug
or.ug
org.ug
sc.ug
us.ug
uk
ac.uk
co.uk
gov.uk
ltd.uk
me.uk
net.uk
nhs.uk
org.uk
plc.uk
police.uk
*.sch.uk
us
dni.us
isa.us
nsn.us
ak.us
al.us
ar.us
as.us
az.us
ca.us
co.us
ct.us
dc.us
de.us
fl.us
ga.us
gu.us
hi.us
ia.us
id.us
il.us
in.us
ks.us
ky.us
la.us
ma.us
md.us
me.us
mi.us
mn.us
mo.us
ms.us
mt.us
nc.us
nd.us
ne.us
nh.us
nj.us
nm.us
nv.us
ny.us
oh.us
ok.us
or.us
pa.us
pr.us
ri.us
sc.us
sd.us
tn.us
tx.us
ut.us
va.us
vi.us
vt.us
wa.us
wi.us
wv.us
wy.us
k12.ak.us
k12.al.us
k12.ar.us
k12.as.us
k12.az.us
k12.ca.us
k12.co.us
k12.ct.us
k12.dc.us
k12.fl.us
k12.ga.us
k12.gu.us
k12.ia.us
k12.id.us
k12.il.us
k12.in.us
k12.ks.us
k12.ky.us
k12.la.us
k12.ma.us
k12.md.us
k12.me.us
k12.mi.us
k12.mn.us
k12.mo.us
k12.ms.us
k12.mt.us
k12.nc.us
k12.ne.us
k12.nh.us
k12.nj.us
k12.nm.us
k12.nv.us
k12.ny.us
k12.oh.us
k12.ok.us
k12.or.us
k12.pa.us
k12.pr.us
k12.sc.us
k12.tn.us
k12.tx.us
k12.ut.us
k12.va.us
k12.vi.us
k12.vt.us
k12.wa.us
k12.wi.us
cc.ak.us
lib.ak.us
cc.al.us
lib.al.us
cc.ar.us
lib.ar.us
cc.as.us
lib.as.us
cc.az.us
lib.az.us
cc.ca.us
lib.ca.us
cc.co.us
lib.co.us
cc.ct.us
lib.ct.us
cc.dc.us
lib.dc.us
cc.de.us
cc.fl.us
lib.fl.us
cc.ga.us
lib.ga.us
cc.gu.us
lib.gu.us
cc.hi.us
lib.hi.us
cc.ia.us
lib.ia.us
cc.id.us
lib.id.us
cc.il.us
lib.il.us
cc.in.us
lib.in.us
cc.ks.us
lib.ks.us
cc.ky.us
lib.ky.us
cc.la.us
lib.la.us
cc.ma.us
lib.ma.us
cc.md.us
lib.md.us
cc.me.us
lib.me.us
cc.mi.us
lib.mi.us
cc.mn.us
lib.mn.us
cc.mo.us
lib.mo.us
cc.ms.us
cc.mt.us
lib.mt.us
cc.nc.us
lib.nc.us
cc.ne.us
lib.ne.us
cc.nh.us
lib.nh.us
cc.nj.us
lib.nj.us
cc.nm.us
lib.nm.us
cc.nv.us
lib.nv.us
cc.ny.us
lib.ny.us
cc.oh.us
lib.oh.us
cc.ok.us
lib.ok.us
cc.or.us
lib.or.us
cc.pa.us
lib.pa.us
cc.pr.us
lib.pr.us
cc.ri.us
lib.ri.us
cc.sc.us
lib.sc.us
cc.sd.us
lib.sd.us
cc.tn.us
lib.tn.us
cc.tx.us
lib.tx.us
cc.ut.us
lib.ut.us
cc.va.us
lib.va.us
cc.vi.us
lib.vi.us
cc.vt.us
lib.vt.us
cc.wa.us
lib.wa.us
cc.wi.us
lib.wi.us
cc.wv.us
cc.wy.us
k12.wy.us
lib.wy.us
chtr.k12.ma.us
paroch.k12.ma.us
pvt.k12.ma.us
ann-arbor.mi.us
cog.mi.us
dst.mi.us
eaton.mi.us
gen.mi.us
mus.mi.us
tec.mi.us
washtenaw.mi.us
uy
com.uy
edu.uy
gub.uy
mil.uy
net.uy
org.uy
uz
co.uz
com.uz
net.uz
org.uz
va
vc
com.vc
edu.vc
gov.vc
mil.vc
net.vc
org.vc
ve
arts.ve
bib.ve
co.ve
com.ve
e12.ve
edu.ve
emprende.ve
firm.ve
gob.ve
gov.ve
ia.ve
info.ve
int.ve
mil.ve
net.ve
nom.ve
org.ve
rar.ve
rec.ve
store.ve
tec.ve
web.ve
vg
edu.vg
vi
co.vi
com.vi
k12.vi
net.vi
org.vi
vn
ac.vn
ad.vn
ai.vn
ap.vn
biz.vn
com.vn
edu.vn
gov.vn
health.vn
id.vn
info.vn
int.vn
io.vn
name.vn
net.vn
on.vn
org.vn
pro.vn
angiang.vn
bacgiang.vn
backan.vn
baclieu.vn
bacninh.vn
baria-vungtau.vn
bentre.vn
binhdinh.vn
binhduong.vn
binhphuoc.vn
binhthuan.vn
camau.vn
cantho.vn
caobang.vn
daklak.vn
daknong.vn
danang.vn
dienbien.vn
dongnai.vn
dongthap.vn
gialai.vn
hagiang.vn
haiduong.vn
haiphong.vn
hanam.vn
hanoi.vn
hatinh.vn
haugiang.vn
hoabinh.vn
hue.vn
hungyen.vn
khanhhoa.vn
kiengiang.vn
kontum.vn
laichau.vn
lamdong.vn
langson.vn
laocai.vn
longan.vn
namdinh.vn
nghean.vn
ninhbinh.vn
ninhthuan.vn
phutho.vn
phuyen.vn
quangbinh.vn
quangnam.vn
quangngai.vn
quangninh.vn
quangtri.vn
soctrang.vn
sonla.vn
tayninh.vn
thaibinh.vn
thainguyen.vn
thanhhoa.vn
thanhphohochiminh.vn
thuathienhue.vn
tiengiang.vn
travinh.vn
tuyenquang.vn
vinhlong.vn
vinhphuc.vn
yenbai.vn
vu
com.vu
edu.vu
net.vu
org.vu
wf
ws
com.ws
edu.ws
gov.ws
net.ws
org.ws
yt
\u0627\u0645\u0627\u0631\u0627\u062A
\u0570\u0561\u0575
\u09AC\u09BE\u0982\u09B2\u09BE
\u0431\u0433
\u0627\u0644\u0628\u062D\u0631\u064A\u0646
\u0431\u0435\u043B
\u4E2D\u56FD
\u4E2D\u570B
\u0627\u0644\u062C\u0632\u0627\u0626\u0631
\u0645\u0635\u0631
\u0435\u044E
\u03B5\u03C5
\u0645\u0648\u0631\u064A\u062A\u0627\u0646\u064A\u0627
\u10D2\u10D4
\u03B5\u03BB
\u9999\u6E2F
\u500B\u4EBA.\u9999\u6E2F
\u516C\u53F8.\u9999\u6E2F
\u653F\u5E9C.\u9999\u6E2F
\u6559\u80B2.\u9999\u6E2F
\u7D44\u7E54.\u9999\u6E2F
\u7DB2\u7D61.\u9999\u6E2F
\u0CAD\u0CBE\u0CB0\u0CA4
\u0B2D\u0B3E\u0B30\u0B24
\u09AD\u09BE\u09F0\u09A4
\u092D\u093E\u0930\u0924\u092E\u094D
\u092D\u093E\u0930\u094B\u0924
\u0680\u0627\u0631\u062A
\u0D2D\u0D3E\u0D30\u0D24\u0D02
\u092D\u093E\u0930\u0924
\u0628\u0627\u0631\u062A
\u0628\u06BE\u0627\u0631\u062A
\u0C2D\u0C3E\u0C30\u0C24\u0C4D
\u0AAD\u0ABE\u0AB0\u0AA4
\u0A2D\u0A3E\u0A30\u0A24
\u09AD\u09BE\u09B0\u09A4
\u0B87\u0BA8\u0BCD\u0BA4\u0BBF\u0BAF\u0BBE
\u0627\u06CC\u0631\u0627\u0646
\u0627\u064A\u0631\u0627\u0646
\u0639\u0631\u0627\u0642
\u0627\u0644\u0627\u0631\u062F\u0646
\uD55C\uAD6D
\u049B\u0430\u0437
\u0EA5\u0EB2\u0EA7
\u0DBD\u0D82\u0D9A\u0DCF
\u0B87\u0BB2\u0B99\u0BCD\u0B95\u0BC8
\u0627\u0644\u0645\u063A\u0631\u0628
\u043C\u043A\u0434
\u043C\u043E\u043D
\u6FB3\u9580
\u6FB3\u95E8
\u0645\u0644\u064A\u0633\u064A\u0627
\u0639\u0645\u0627\u0646
\u067E\u0627\u06A9\u0633\u062A\u0627\u0646
\u067E\u0627\u0643\u0633\u062A\u0627\u0646
\u0641\u0644\u0633\u0637\u064A\u0646
\u0441\u0440\u0431
\u0430\u043A.\u0441\u0440\u0431
\u043E\u0431\u0440.\u0441\u0440\u0431
\u043E\u0434.\u0441\u0440\u0431
\u043E\u0440\u0433.\u0441\u0440\u0431
\u043F\u0440.\u0441\u0440\u0431
\u0443\u043F\u0440.\u0441\u0440\u0431
\u0440\u0444
\u0642\u0637\u0631
\u0627\u0644\u0633\u0639\u0648\u062F\u064A\u0629
\u0627\u0644\u0633\u0639\u0648\u062F\u06CC\u0629
\u0627\u0644\u0633\u0639\u0648\u062F\u06CC\u06C3
\u0627\u0644\u0633\u0639\u0648\u062F\u064A\u0647
\u0633\u0648\u062F\u0627\u0646
\u65B0\u52A0\u5761
\u0B9A\u0BBF\u0B99\u0BCD\u0B95\u0BAA\u0BCD\u0BAA\u0BC2\u0BB0\u0BCD
\u0633\u0648\u0631\u064A\u0629
\u0633\u0648\u0631\u064A\u0627
\u0E44\u0E17\u0E22
\u0E17\u0E2B\u0E32\u0E23.\u0E44\u0E17\u0E22
\u0E18\u0E38\u0E23\u0E01\u0E34\u0E08.\u0E44\u0E17\u0E22
\u0E40\u0E19\u0E47\u0E15.\u0E44\u0E17\u0E22
\u0E23\u0E31\u0E10\u0E1A\u0E32\u0E25.\u0E44\u0E17\u0E22
\u0E28\u0E36\u0E01\u0E29\u0E32.\u0E44\u0E17\u0E22
\u0E2D\u0E07\u0E04\u0E4C\u0E01\u0E23.\u0E44\u0E17\u0E22
\u062A\u0648\u0646\u0633
\u53F0\u7063
\u53F0\u6E7E
\u81FA\u7063
\u0443\u043A\u0440
\u0627\u0644\u064A\u0645\u0646
xxx
ye
com.ye
edu.ye
gov.ye
mil.ye
net.ye
org.ye
ac.za
agric.za
alt.za
co.za
edu.za
gov.za
grondar.za
law.za
mil.za
net.za
ngo.za
nic.za
nis.za
nom.za
org.za
school.za
tm.za
web.za
zm
ac.zm
biz.zm
co.zm
com.zm
edu.zm
gov.zm
info.zm
mil.zm
net.zm
org.zm
sch.zm
zw
ac.zw
co.zw
gov.zw
mil.zw
org.zw
aaa
aarp
abb
abbott
abbvie
abc
able
abogado
abudhabi
academy
accenture
accountant
accountants
aco
actor
ads
adult
aeg
aetna
afl
africa
agakhan
agency
aig
airbus
airforce
airtel
akdn
alibaba
alipay
allfinanz
allstate
ally
alsace
alstom
amazon
americanexpress
americanfamily
amex
amfam
amica
amsterdam
analytics
android
anquan
anz
aol
apartments
app
apple
aquarelle
arab
aramco
archi
army
art
arte
asda
associates
athleta
attorney
auction
audi
audible
audio
auspost
author
auto
autos
aws
axa
azure
baby
baidu
banamex
band
bank
bar
barcelona
barclaycard
barclays
barefoot
bargains
baseball
basketball
bauhaus
bayern
bbc
bbt
bbva
bcg
bcn
beats
beauty
beer
berlin
best
bestbuy
bet
bharti
bible
bid
bike
bing
bingo
bio
black
blackfriday
blockbuster
blog
bloomberg
blue
bms
bmw
bnpparibas
boats
boehringer
bofa
bom
bond
boo
book
booking
bosch
bostik
boston
bot
boutique
box
bradesco
bridgestone
broadway
broker
brother
brussels
build
builders
business
buy
buzz
bzh
cab
cafe
cal
call
calvinklein
cam
camera
camp
canon
capetown
capital
capitalone
car
caravan
cards
care
career
careers
cars
casa
case
cash
casino
catering
catholic
cba
cbn
cbre
center
ceo
cern
cfa
cfd
chanel
channel
charity
chase
chat
cheap
chintai
christmas
chrome
church
cipriani
circle
cisco
citadel
citi
citic
city
claims
cleaning
click
clinic
clinique
clothing
cloud
club
clubmed
coach
codes
coffee
college
cologne
commbank
community
company
compare
computer
comsec
condos
construction
consulting
contact
contractors
cooking
cool
corsica
country
coupon
coupons
courses
cpa
credit
creditcard
creditunion
cricket
crown
crs
cruise
cruises
cuisinella
cymru
cyou
dad
dance
data
date
dating
datsun
day
dclk
dds
deal
dealer
deals
degree
delivery
dell
deloitte
delta
democrat
dental
dentist
desi
design
dev
dhl
diamonds
diet
digital
direct
directory
discount
discover
dish
diy
dnp
docs
doctor
dog
domains
dot
download
drive
dtv
dubai
dupont
durban
dvag
dvr
earth
eat
eco
edeka
education
email
emerck
energy
engineer
engineering
enterprises
epson
equipment
ericsson
erni
esq
estate
eurovision
eus
events
exchange
expert
exposed
express
extraspace
fage
fail
fairwinds
faith
family
fan
fans
farm
farmers
fashion
fast
fedex
feedback
ferrari
ferrero
fidelity
fido
film
final
finance
financial
fire
firestone
firmdale
fish
fishing
fit
fitness
flickr
flights
flir
florist
flowers
fly
foo
food
football
ford
forex
forsale
forum
foundation
fox
free
fresenius
frl
frogans
frontier
ftr
fujitsu
fun
fund
furniture
futbol
fyi
gal
gallery
gallo
gallup
game
games
gap
garden
gay
gbiz
gdn
gea
gent
genting
george
ggee
gift
gifts
gives
giving
glass
gle
global
globo
gmail
gmbh
gmo
gmx
godaddy
gold
goldpoint
golf
goodyear
goog
google
gop
got
grainger
graphics
gratis
green
gripe
grocery
group
gucci
guge
guide
guitars
guru
hair
hamburg
hangout
haus
hbo
hdfc
hdfcbank
health
healthcare
help
here
hermes
hiphop
hisamitsu
hitachi
hiv
hkt
hockey
holdings
holiday
homedepot
homegoods
homes
homesense
honda
horse
hospital
host
hosting
hot
hotel
hotels
hotmail
house
how
hsbc
hughes
hyatt
hyundai
ibm
icbc
ice
icu
ieee
ifm
ikano
imamat
imdb
immo
immobilien
inc
industries
infiniti
ing
ink
institute
insurance
insure
international
intuit
investments
ipiranga
irish
ismaili
ist
istanbul
itau
itv
jaguar
java
jcb
jeep
jetzt
jewelry
jio
jll
jmp
jnj
joburg
jot
joy
jpmorgan
jprs
juegos
kaufen
kddi
kerryhotels
kerryproperties
kfh
kia
kids
kim
kindle
kitchen
kiwi
koeln
komatsu
kosher
kpmg
kpn
krd
kred
kuokgroup
kyoto
lacaixa
lamborghini
lamer
land
landrover
lanxess
lasalle
lat
latino
latrobe
law
lawyer
lds
lease
leclerc
lefrak
legal
lego
lexus
lgbt
lidl
life
lifeinsurance
lifestyle
lighting
like
lilly
limited
limo
lincoln
link
live
living
llc
llp
loan
loans
locker
locus
lol
london
lotte
lotto
love
lpl
lplfinancial
ltd
ltda
lundbeck
luxe
luxury
madrid
maif
maison
makeup
man
management
mango
map
market
marketing
markets
marriott
marshalls
mattel
mba
mckinsey
med
media
meet
melbourne
meme
memorial
men
menu
merck
merckmsd
miami
microsoft
mini
mint
mit
mitsubishi
mlb
mls
mma
mobile
moda
moe
moi
mom
monash
money
monster
mormon
mortgage
moscow
moto
motorcycles
mov
movie
msd
mtn
mtr
music
nab
nagoya
navy
nba
nec
netbank
netflix
network
neustar
new
news
next
nextdirect
nexus
nfl
ngo
nhk
nico
nike
nikon
ninja
nissan
nissay
nokia
norton
now
nowruz
nowtv
nra
nrw
ntt
nyc
obi
observer
office
okinawa
olayan
olayangroup
ollo
omega
one
ong
onl
online
ooo
open
oracle
orange
organic
origins
osaka
otsuka
ott
ovh
page
panasonic
paris
pars
partners
parts
party
pay
pccw
pet
pfizer
pharmacy
phd
philips
phone
photo
photography
photos
physio
pics
pictet
pictures
pid
pin
ping
pink
pioneer
pizza
place
play
playstation
plumbing
plus
pnc
pohl
poker
politie
porn
praxi
press
prime
prod
productions
prof
progressive
promo
properties
property
protection
pru
prudential
pub
pwc
qpon
quebec
quest
racing
radio
read
realestate
realtor
realty
recipes
red
redumbrella
rehab
reise
reisen
reit
reliance
ren
rent
rentals
repair
report
republican
rest
restaurant
review
reviews
rexroth
rich
richardli
ricoh
ril
rio
rip
rocks
rodeo
rogers
room
rsvp
rugby
ruhr
run
rwe
ryukyu
saarland
safe
safety
sakura
sale
salon
samsclub
samsung
sandvik
sandvikcoromant
sanofi
sap
sarl
sas
save
saxo
sbi
sbs
scb
schaeffler
schmidt
scholarships
school
schule
schwarz
science
scot
search
seat
secure
security
seek
select
sener
services
seven
sew
sex
sexy
sfr
shangrila
sharp
shell
shia
shiksha
shoes
shop
shopping
shouji
show
silk
sina
singles
site
ski
skin
sky
skype
sling
smart
smile
sncf
soccer
social
softbank
software
sohu
solar
solutions
song
sony
soy
spa
space
sport
spot
srl
stada
staples
star
statebank
statefarm
stc
stcgroup
stockholm
storage
store
stream
studio
study
style
sucks
supplies
supply
support
surf
surgery
suzuki
swatch
swiss
sydney
systems
tab
taipei
talk
taobao
target
tatamotors
tatar
tattoo
tax
taxi
tci
tdk
team
tech
technology
temasek
tennis
teva
thd
theater
theatre
tiaa
tickets
tienda
tips
tires
tirol
tjmaxx
tjx
tkmaxx
tmall
today
tokyo
tools
top
toray
toshiba
total
tours
town
toyota
toys
trade
trading
training
travel
travelers
travelersinsurance
trust
trv
tube
tui
tunes
tushu
tvs
ubank
ubs
unicom
university
uno
uol
ups
vacations
vana
vanguard
vegas
ventures
verisign
versicherung
vet
viajes
video
vig
viking
villas
vin
vip
virgin
visa
vision
viva
vivo
vlaanderen
vodka
volvo
vote
voting
voto
voyage
wales
walmart
walter
wang
wanggou
watch
watches
weather
weatherchannel
web
webcam
weber
website
wed
wedding
weibo
weir
whoswho
wien
wiki
williamhill
win
windows
wine
winners
wme
woodside
work
works
world
wow
wtc
wtf
xbox
xerox
xihuan
xin
\u0915\u0949\u092E
\u30BB\u30FC\u30EB
\u4F5B\u5C71
\u6148\u5584
\u96C6\u56E2
\u5728\u7EBF
\u70B9\u770B
\u0E04\u0E2D\u0E21
\u516B\u5366
\u0645\u0648\u0642\u0639
\u516C\u76CA
\u516C\u53F8
\u9999\u683C\u91CC\u62C9
\u7F51\u7AD9
\u79FB\u52A8
\u6211\u7231\u4F60
\u043C\u043E\u0441\u043A\u0432\u0430
\u043A\u0430\u0442\u043E\u043B\u0438\u043A
\u043E\u043D\u043B\u0430\u0439\u043D
\u0441\u0430\u0439\u0442
\u8054\u901A
\u05E7\u05D5\u05DD
\u65F6\u5C1A
\u5FAE\u535A
\u6DE1\u9A6C\u9521
\u30D5\u30A1\u30C3\u30B7\u30E7\u30F3
\u043E\u0440\u0433
\u0928\u0947\u091F
\u30B9\u30C8\u30A2
\u30A2\u30DE\u30BE\u30F3
\uC0BC\uC131
\u5546\u6807
\u5546\u5E97
\u5546\u57CE
\u0434\u0435\u0442\u0438
\u30DD\u30A4\u30F3\u30C8
\u65B0\u95FB
\u5BB6\u96FB
\u0643\u0648\u0645
\u4E2D\u6587\u7F51
\u4E2D\u4FE1
\u5A31\u4E50
\u8C37\u6B4C
\u96FB\u8A0A\u76C8\u79D1
\u8D2D\u7269
\u30AF\u30E9\u30A6\u30C9
\u901A\u8CA9
\u7F51\u5E97
\u0938\u0902\u0917\u0920\u0928
\u9910\u5385
\u7F51\u7EDC
\u043A\u043E\u043C
\u4E9A\u9A6C\u900A
\u98DF\u54C1
\u98DE\u5229\u6D66
\u624B\u673A
\u0627\u0631\u0627\u0645\u0643\u0648
\u0627\u0644\u0639\u0644\u064A\u0627\u0646
\u0628\u0627\u0632\u0627\u0631
\u0627\u0628\u0648\u0638\u0628\u064A
\u0643\u0627\u062B\u0648\u0644\u064A\u0643
\u0647\u0645\u0631\u0627\u0647
\uB2F7\uCEF4
\u653F\u5E9C
\u0634\u0628\u0643\u0629
\u0628\u064A\u062A\u0643
\u0639\u0631\u0628
\u673A\u6784
\u7EC4\u7EC7\u673A\u6784
\u5065\u5EB7
\u62DB\u8058
\u0440\u0443\u0441
\u5927\u62FF
\u307F\u3093\u306A
\u30B0\u30FC\u30B0\u30EB
\u4E16\u754C
\u66F8\u7C4D
\u7F51\u5740
\uB2F7\uB137
\u30B3\u30E0
\u5929\u4E3B\u6559
\u6E38\u620F
verm\xF6gensberater
verm\xF6gensberatung
\u4F01\u4E1A
\u4FE1\u606F
\u5609\u91CC\u5927\u9152\u5E97
\u5609\u91CC
\u5E7F\u4E1C
\u653F\u52A1
xyz
yachts
yahoo
yamaxun
yandex
yodobashi
yoga
yokohama
you
youtube
yun
zappos
zara
zero
zip
zone
zuerich
co.krd
edu.krd
art.pl
gliwice.pl
krakow.pl
poznan.pl
wroc.pl
zakopane.pl
cc.ua
inf.ua
ltd.ua
611.to
a2hosted.com
cpserver.com
abyme.dev
activetrail.biz
myaddr.dev
myaddr.io
dyn.addr.tools
myaddr.tools
adobeaemcloud.com
*.dev.adobeaemcloud.com
aem.live
hlx.live
adobeaemcloud.net
aem.network
aem.page
hlx.page
aem.reviews
adobeio-static.net
adobeioruntime.net
africa.com
*.auiusercontent.com
beep.pl
aiven.app
*.aivencloud.com
akadns.net
akamai.net
akamai-staging.net
akamaiedge.net
akamaiedge-staging.net
akamaihd.net
akamaihd-staging.net
akamaiorigin.net
akamaiorigin-staging.net
akamaized.net
akamaized-staging.net
edgekey.net
edgekey-staging.net
edgesuite.net
edgesuite-staging.net
barsy.ca
*.compute.estate
*.alces.network
alibabacloudcs.com
*.ztna-dingtalk.com
ms.fun
ms.show
kasserver.com
altervista.org
alwaysdata.net
myamaze.net
execute-api.cn-north-1.amazonaws.com.cn
execute-api.cn-northwest-1.amazonaws.com.cn
execute-api.af-south-1.amazonaws.com
execute-api.ap-east-1.amazonaws.com
execute-api.ap-northeast-1.amazonaws.com
execute-api.ap-northeast-2.amazonaws.com
execute-api.ap-northeast-3.amazonaws.com
execute-api.ap-south-1.amazonaws.com
execute-api.ap-south-2.amazonaws.com
execute-api.ap-southeast-1.amazonaws.com
execute-api.ap-southeast-2.amazonaws.com
execute-api.ap-southeast-3.amazonaws.com
execute-api.ap-southeast-4.amazonaws.com
execute-api.ap-southeast-5.amazonaws.com
execute-api.ca-central-1.amazonaws.com
execute-api.ca-west-1.amazonaws.com
execute-api.eu-central-1.amazonaws.com
execute-api.eu-central-2.amazonaws.com
execute-api.eu-north-1.amazonaws.com
execute-api.eu-south-1.amazonaws.com
execute-api.eu-south-2.amazonaws.com
execute-api.eu-west-1.amazonaws.com
execute-api.eu-west-2.amazonaws.com
execute-api.eu-west-3.amazonaws.com
execute-api.il-central-1.amazonaws.com
execute-api.me-central-1.amazonaws.com
execute-api.me-south-1.amazonaws.com
execute-api.sa-east-1.amazonaws.com
execute-api.us-east-1.amazonaws.com
execute-api.us-east-2.amazonaws.com
execute-api.us-gov-east-1.amazonaws.com
execute-api.us-gov-west-1.amazonaws.com
execute-api.us-west-1.amazonaws.com
execute-api.us-west-2.amazonaws.com
consent-portal.bedrock-agentcore.ap-northeast-1.amazonaws.com
consent-portal.bedrock-agentcore.ap-northeast-2.amazonaws.com
consent-portal.bedrock-agentcore.ap-south-1.amazonaws.com
consent-portal.bedrock-agentcore.ap-south-2.amazonaws.com
consent-portal.bedrock-agentcore.ap-southeast-1.amazonaws.com
consent-portal.bedrock-agentcore.ap-southeast-2.amazonaws.com
consent-portal.bedrock-agentcore.ap-southeast-5.amazonaws.com
consent-portal.bedrock-agentcore.ap-southeast-7.amazonaws.com
consent-portal.bedrock-agentcore.ca-central-1.amazonaws.com
consent-portal.bedrock-agentcore.eu-central-1.amazonaws.com
consent-portal.bedrock-agentcore.eu-north-1.amazonaws.com
consent-portal.bedrock-agentcore.eu-south-1.amazonaws.com
consent-portal.bedrock-agentcore.eu-south-2.amazonaws.com
consent-portal.bedrock-agentcore.eu-west-1.amazonaws.com
consent-portal.bedrock-agentcore.eu-west-2.amazonaws.com
consent-portal.bedrock-agentcore.eu-west-3.amazonaws.com
consent-portal.bedrock-agentcore.sa-east-1.amazonaws.com
consent-portal.bedrock-agentcore.us-east-1.amazonaws.com
consent-portal.bedrock-agentcore.us-east-2.amazonaws.com
consent-portal.bedrock-agentcore.us-gov-west-1.amazonaws.com
consent-portal.bedrock-agentcore.us-west-1.amazonaws.com
consent-portal.bedrock-agentcore.us-west-2.amazonaws.com
cloudfront.net
auth.af-south-1.amazoncognito.com
auth.ap-east-1.amazoncognito.com
auth.ap-east-2.amazoncognito.com
auth.ap-northeast-1.amazoncognito.com
auth.ap-northeast-2.amazoncognito.com
auth.ap-northeast-3.amazoncognito.com
auth.ap-south-1.amazoncognito.com
auth.ap-south-2.amazoncognito.com
auth.ap-southeast-1.amazoncognito.com
auth.ap-southeast-2.amazoncognito.com
auth.ap-southeast-3.amazoncognito.com
auth.ap-southeast-4.amazoncognito.com
auth.ap-southeast-5.amazoncognito.com
auth.ap-southeast-6.amazoncognito.com
auth.ap-southeast-7.amazoncognito.com
auth.ca-central-1.amazoncognito.com
auth.ca-west-1.amazoncognito.com
auth.eu-central-1.amazoncognito.com
auth.eu-central-2.amazoncognito.com
auth.eu-north-1.amazoncognito.com
auth.eu-south-1.amazoncognito.com
auth.eu-south-2.amazoncognito.com
auth.eu-west-1.amazoncognito.com
auth.eu-west-2.amazoncognito.com
auth.eu-west-3.amazoncognito.com
auth.il-central-1.amazoncognito.com
auth.me-central-1.amazoncognito.com
auth.me-south-1.amazoncognito.com
auth.mx-central-1.amazoncognito.com
auth.sa-east-1.amazoncognito.com
auth.us-east-1.amazoncognito.com
auth-fips.us-east-1.amazoncognito.com
auth.us-east-2.amazoncognito.com
auth-fips.us-east-2.amazoncognito.com
auth-fips.us-gov-east-1.amazoncognito.com
auth-fips.us-gov-west-1.amazoncognito.com
auth.us-west-1.amazoncognito.com
auth-fips.us-west-1.amazoncognito.com
auth.us-west-2.amazoncognito.com
auth-fips.us-west-2.amazoncognito.com
auth.cognito-idp.eusc-de-east-1.on.amazonwebservices.eu
*.compute.amazonaws.com.cn
*.compute.amazonaws.com
*.compute-1.amazonaws.com
us-east-1.amazonaws.com
emrappui-prod.cn-north-1.amazonaws.com.cn
emrnotebooks-prod.cn-north-1.amazonaws.com.cn
emrstudio-prod.cn-north-1.amazonaws.com.cn
emrappui-prod.cn-northwest-1.amazonaws.com.cn
emrnotebooks-prod.cn-northwest-1.amazonaws.com.cn
emrstudio-prod.cn-northwest-1.amazonaws.com.cn
emrappui-prod.af-south-1.amazonaws.com
emrnotebooks-prod.af-south-1.amazonaws.com
emrstudio-prod.af-south-1.amazonaws.com
emrappui-prod.ap-east-1.amazonaws.com
emrnotebooks-prod.ap-east-1.amazonaws.com
emrstudio-prod.ap-east-1.amazonaws.com
emrappui-prod.ap-northeast-1.amazonaws.com
emrnotebooks-prod.ap-northeast-1.amazonaws.com
emrstudio-prod.ap-northeast-1.amazonaws.com
emrappui-prod.ap-northeast-2.amazonaws.com
emrnotebooks-prod.ap-northeast-2.amazonaws.com
emrstudio-prod.ap-northeast-2.amazonaws.com
emrappui-prod.ap-northeast-3.amazonaws.com
emrnotebooks-prod.ap-northeast-3.amazonaws.com
emrstudio-prod.ap-northeast-3.amazonaws.com
emrappui-prod.ap-south-1.amazonaws.com
emrnotebooks-prod.ap-south-1.amazonaws.com
emrstudio-prod.ap-south-1.amazonaws.com
emrappui-prod.ap-south-2.amazonaws.com
emrnotebooks-prod.ap-south-2.amazonaws.com
emrstudio-prod.ap-south-2.amazonaws.com
emrappui-prod.ap-southeast-1.amazonaws.com
emrnotebooks-prod.ap-southeast-1.amazonaws.com
emrstudio-prod.ap-southeast-1.amazonaws.com
emrappui-prod.ap-southeast-2.amazonaws.com
emrnotebooks-prod.ap-southeast-2.amazonaws.com
emrstudio-prod.ap-southeast-2.amazonaws.com
emrappui-prod.ap-southeast-3.amazonaws.com
emrnotebooks-prod.ap-southeast-3.amazonaws.com
emrstudio-prod.ap-southeast-3.amazonaws.com
emrappui-prod.ap-southeast-4.amazonaws.com
emrnotebooks-prod.ap-southeast-4.amazonaws.com
emrstudio-prod.ap-southeast-4.amazonaws.com
emrappui-prod.ca-central-1.amazonaws.com
emrnotebooks-prod.ca-central-1.amazonaws.com
emrstudio-prod.ca-central-1.amazonaws.com
emrappui-prod.ca-west-1.amazonaws.com
emrnotebooks-prod.ca-west-1.amazonaws.com
emrstudio-prod.ca-west-1.amazonaws.com
emrappui-prod.eu-central-1.amazonaws.com
emrnotebooks-prod.eu-central-1.amazonaws.com
emrstudio-prod.eu-central-1.amazonaws.com
emrappui-prod.eu-central-2.amazonaws.com
emrnotebooks-prod.eu-central-2.amazonaws.com
emrstudio-prod.eu-central-2.amazonaws.com
emrappui-prod.eu-north-1.amazonaws.com
emrnotebooks-prod.eu-north-1.amazonaws.com
emrstudio-prod.eu-north-1.amazonaws.com
emrappui-prod.eu-south-1.amazonaws.com
emrnotebooks-prod.eu-south-1.amazonaws.com
emrstudio-prod.eu-south-1.amazonaws.com
emrappui-prod.eu-south-2.amazonaws.com
emrnotebooks-prod.eu-south-2.amazonaws.com
emrstudio-prod.eu-south-2.amazonaws.com
emrappui-prod.eu-west-1.amazonaws.com
emrnotebooks-prod.eu-west-1.amazonaws.com
emrstudio-prod.eu-west-1.amazonaws.com
emrappui-prod.eu-west-2.amazonaws.com
emrnotebooks-prod.eu-west-2.amazonaws.com
emrstudio-prod.eu-west-2.amazonaws.com
emrappui-prod.eu-west-3.amazonaws.com
emrnotebooks-prod.eu-west-3.amazonaws.com
emrstudio-prod.eu-west-3.amazonaws.com
emrappui-prod.il-central-1.amazonaws.com
emrnotebooks-prod.il-central-1.amazonaws.com
emrstudio-prod.il-central-1.amazonaws.com
emrappui-prod.me-central-1.amazonaws.com
emrnotebooks-prod.me-central-1.amazonaws.com
emrstudio-prod.me-central-1.amazonaws.com
emrappui-prod.me-south-1.amazonaws.com
emrnotebooks-prod.me-south-1.amazonaws.com
emrstudio-prod.me-south-1.amazonaws.com
emrappui-prod.sa-east-1.amazonaws.com
emrnotebooks-prod.sa-east-1.amazonaws.com
emrstudio-prod.sa-east-1.amazonaws.com
emrappui-prod.us-east-1.amazonaws.com
emrnotebooks-prod.us-east-1.amazonaws.com
emrstudio-prod.us-east-1.amazonaws.com
emrappui-prod.us-east-2.amazonaws.com
emrnotebooks-prod.us-east-2.amazonaws.com
emrstudio-prod.us-east-2.amazonaws.com
emrappui-prod.us-gov-east-1.amazonaws.com
emrnotebooks-prod.us-gov-east-1.amazonaws.com
emrstudio-prod.us-gov-east-1.amazonaws.com
emrappui-prod.us-gov-west-1.amazonaws.com
emrnotebooks-prod.us-gov-west-1.amazonaws.com
emrstudio-prod.us-gov-west-1.amazonaws.com
emrappui-prod.us-west-1.amazonaws.com
emrnotebooks-prod.us-west-1.amazonaws.com
emrstudio-prod.us-west-1.amazonaws.com
emrappui-prod.us-west-2.amazonaws.com
emrnotebooks-prod.us-west-2.amazonaws.com
emrstudio-prod.us-west-2.amazonaws.com
amazonlightsail.com
*.ap-east-1.cs.amazonlightsail.com
*.ap-northeast-1.cs.amazonlightsail.com
*.ap-northeast-2.cs.amazonlightsail.com
*.ap-south-1.cs.amazonlightsail.com
*.ap-southeast-1.cs.amazonlightsail.com
*.ap-southeast-2.cs.amazonlightsail.com
*.ap-southeast-3.cs.amazonlightsail.com
*.ap-southeast-5.cs.amazonlightsail.com
*.ca-central-1.cs.amazonlightsail.com
*.eu-central-1.cs.amazonlightsail.com
*.eu-north-1.cs.amazonlightsail.com
*.eu-south-2.cs.amazonlightsail.com
*.eu-west-1.cs.amazonlightsail.com
*.eu-west-2.cs.amazonlightsail.com
*.eu-west-3.cs.amazonlightsail.com
*.sa-east-1.cs.amazonlightsail.com
*.us-east-1.cs.amazonlightsail.com
*.us-east-2.cs.amazonlightsail.com
*.us-west-2.cs.amazonlightsail.com
*.airflow.af-south-1.on.aws
*.airflow.ap-east-1.on.aws
*.airflow.ap-northeast-1.on.aws
*.airflow.ap-northeast-2.on.aws
*.airflow.ap-northeast-3.on.aws
*.airflow.ap-south-1.on.aws
*.airflow.ap-south-2.on.aws
*.airflow.ap-southeast-1.on.aws
*.airflow.ap-southeast-2.on.aws
*.airflow.ap-southeast-3.on.aws
*.airflow.ap-southeast-4.on.aws
*.airflow.ap-southeast-5.on.aws
*.airflow.ap-southeast-7.on.aws
*.airflow.ca-central-1.on.aws
*.airflow.ca-west-1.on.aws
*.airflow.eu-central-1.on.aws
*.airflow.eu-central-2.on.aws
*.airflow.eu-north-1.on.aws
*.airflow.eu-south-1.on.aws
*.airflow.eu-south-2.on.aws
*.airflow.eu-west-1.on.aws
*.airflow.eu-west-2.on.aws
*.airflow.eu-west-3.on.aws
*.airflow.il-central-1.on.aws
*.airflow.me-central-1.on.aws
*.airflow.me-south-1.on.aws
*.airflow.sa-east-1.on.aws
*.airflow.us-east-1.on.aws
*.airflow.us-east-2.on.aws
*.airflow.us-west-1.on.aws
*.airflow.us-west-2.on.aws
*.cn-north-1.airflow.amazonaws.com.cn
*.cn-northwest-1.airflow.amazonaws.com.cn
*.airflow.cn-north-1.on.amazonwebservices.com.cn
*.airflow.cn-northwest-1.on.amazonwebservices.com.cn
*.af-south-1.airflow.amazonaws.com
*.ap-east-1.airflow.amazonaws.com
*.ap-northeast-1.airflow.amazonaws.com
*.ap-northeast-2.airflow.amazonaws.com
*.ap-northeast-3.airflow.amazonaws.com
*.ap-south-1.airflow.amazonaws.com
*.ap-south-2.airflow.amazonaws.com
*.ap-southeast-1.airflow.amazonaws.com
*.ap-southeast-2.airflow.amazonaws.com
*.ap-southeast-3.airflow.amazonaws.com
*.ap-southeast-4.airflow.amazonaws.com
*.ap-southeast-5.airflow.amazonaws.com
*.ap-southeast-7.airflow.amazonaws.com
*.ca-central-1.airflow.amazonaws.com
*.ca-west-1.airflow.amazonaws.com
*.eu-central-1.airflow.amazonaws.com
*.eu-central-2.airflow.amazonaws.com
*.eu-north-1.airflow.amazonaws.com
*.eu-south-1.airflow.amazonaws.com
*.eu-south-2.airflow.amazonaws.com
*.eu-west-1.airflow.amazonaws.com
*.eu-west-2.airflow.amazonaws.com
*.eu-west-3.airflow.amazonaws.com
*.il-central-1.airflow.amazonaws.com
*.me-central-1.airflow.amazonaws.com
*.me-south-1.airflow.amazonaws.com
*.sa-east-1.airflow.amazonaws.com
*.us-east-1.airflow.amazonaws.com
*.us-east-2.airflow.amazonaws.com
*.us-west-1.airflow.amazonaws.com
*.us-west-2.airflow.amazonaws.com
*.rds.cn-north-1.amazonaws.com.cn
*.rds.cn-northwest-1.amazonaws.com.cn
*.af-south-1.rds.amazonaws.com
*.ap-east-1.rds.amazonaws.com
*.ap-east-2.rds.amazonaws.com
*.ap-northeast-1.rds.amazonaws.com
*.ap-northeast-2.rds.amazonaws.com
*.ap-northeast-3.rds.amazonaws.com
*.ap-south-1.rds.amazonaws.com
*.ap-south-2.rds.amazonaws.com
*.ap-southeast-1.rds.amazonaws.com
*.ap-southeast-2.rds.amazonaws.com
*.ap-southeast-3.rds.amazonaws.com
*.ap-southeast-4.rds.amazonaws.com
*.ap-southeast-5.rds.amazonaws.com
*.ap-southeast-6.rds.amazonaws.com
*.ap-southeast-7.rds.amazonaws.com
*.ca-central-1.rds.amazonaws.com
*.ca-west-1.rds.amazonaws.com
*.eu-central-1.rds.amazonaws.com
*.eu-central-2.rds.amazonaws.com
*.eu-west-1.rds.amazonaws.com
*.eu-west-2.rds.amazonaws.com
*.eu-west-3.rds.amazonaws.com
*.il-central-1.rds.amazonaws.com
*.me-central-1.rds.amazonaws.com
*.me-south-1.rds.amazonaws.com
*.mx-central-1.rds.amazonaws.com
*.sa-east-1.rds.amazonaws.com
*.us-east-1.rds.amazonaws.com
*.us-east-2.rds.amazonaws.com
*.us-gov-east-1.rds.amazonaws.com
*.us-gov-west-1.rds.amazonaws.com
*.us-northeast-1.rds.amazonaws.com
*.us-west-1.rds.amazonaws.com
*.us-west-2.rds.amazonaws.com
s3.dualstack.cn-north-1.amazonaws.com.cn
s3-accesspoint.dualstack.cn-north-1.amazonaws.com.cn
s3-website.dualstack.cn-north-1.amazonaws.com.cn
s3.cn-north-1.amazonaws.com.cn
s3-accesspoint.cn-north-1.amazonaws.com.cn
s3-deprecated.cn-north-1.amazonaws.com.cn
s3-object-lambda.cn-north-1.amazonaws.com.cn
s3-website.cn-north-1.amazonaws.com.cn
s3.dualstack.cn-northwest-1.amazonaws.com.cn
s3-accesspoint.dualstack.cn-northwest-1.amazonaws.com.cn
s3.cn-northwest-1.amazonaws.com.cn
s3-accesspoint.cn-northwest-1.amazonaws.com.cn
s3-object-lambda.cn-northwest-1.amazonaws.com.cn
s3-website.cn-northwest-1.amazonaws.com.cn
s3.dualstack.af-south-1.amazonaws.com
s3-accesspoint.dualstack.af-south-1.amazonaws.com
s3-website.dualstack.af-south-1.amazonaws.com
s3.af-south-1.amazonaws.com
s3-accesspoint.af-south-1.amazonaws.com
s3-object-lambda.af-south-1.amazonaws.com
s3-website.af-south-1.amazonaws.com
s3.dualstack.ap-east-1.amazonaws.com
s3-accesspoint.dualstack.ap-east-1.amazonaws.com
s3.ap-east-1.amazonaws.com
s3-accesspoint.ap-east-1.amazonaws.com
s3-object-lambda.ap-east-1.amazonaws.com
s3-website.ap-east-1.amazonaws.com
s3.dualstack.ap-northeast-1.amazonaws.com
s3-accesspoint.dualstack.ap-northeast-1.amazonaws.com
s3-website.dualstack.ap-northeast-1.amazonaws.com
s3.ap-northeast-1.amazonaws.com
s3-accesspoint.ap-northeast-1.amazonaws.com
s3-object-lambda.ap-northeast-1.amazonaws.com
s3-website.ap-northeast-1.amazonaws.com
s3.dualstack.ap-northeast-2.amazonaws.com
s3-accesspoint.dualstack.ap-northeast-2.amazonaws.com
s3-website.dualstack.ap-northeast-2.amazonaws.com
s3.ap-northeast-2.amazonaws.com
s3-accesspoint.ap-northeast-2.amazonaws.com
s3-object-lambda.ap-northeast-2.amazonaws.com
s3-website.ap-northeast-2.amazonaws.com
s3.dualstack.ap-northeast-3.amazonaws.com
s3-accesspoint.dualstack.ap-northeast-3.amazonaws.com
s3-website.dualstack.ap-northeast-3.amazonaws.com
s3.ap-northeast-3.amazonaws.com
s3-accesspoint.ap-northeast-3.amazonaws.com
s3-object-lambda.ap-northeast-3.amazonaws.com
s3-website.ap-northeast-3.amazonaws.com
s3.dualstack.ap-south-1.amazonaws.com
s3-accesspoint.dualstack.ap-south-1.amazonaws.com
s3-website.dualstack.ap-south-1.amazonaws.com
s3.ap-south-1.amazonaws.com
s3-accesspoint.ap-south-1.amazonaws.com
s3-object-lambda.ap-south-1.amazonaws.com
s3-website.ap-south-1.amazonaws.com
s3.dualstack.ap-south-2.amazonaws.com
s3-accesspoint.dualstack.ap-south-2.amazonaws.com
s3-website.dualstack.ap-south-2.amazonaws.com
s3.ap-south-2.amazonaws.com
s3-accesspoint.ap-south-2.amazonaws.com
s3-object-lambda.ap-south-2.amazonaws.com
s3-website.ap-south-2.amazonaws.com
s3.dualstack.ap-southeast-1.amazonaws.com
s3-accesspoint.dualstack.ap-southeast-1.amazonaws.com
s3-website.dualstack.ap-southeast-1.amazonaws.com
s3.ap-southeast-1.amazonaws.com
s3-accesspoint.ap-southeast-1.amazonaws.com
s3-object-lambda.ap-southeast-1.amazonaws.com
s3-website.ap-southeast-1.amazonaws.com
s3.dualstack.ap-southeast-2.amazonaws.com
s3-accesspoint.dualstack.ap-southeast-2.amazonaws.com
s3-website.dualstack.ap-southeast-2.amazonaws.com
s3.ap-southeast-2.amazonaws.com
s3-accesspoint.ap-southeast-2.amazonaws.com
s3-object-lambda.ap-southeast-2.amazonaws.com
s3-website.ap-southeast-2.amazonaws.com
s3.dualstack.ap-southeast-3.amazonaws.com
s3-accesspoint.dualstack.ap-southeast-3.amazonaws.com
s3-website.dualstack.ap-southeast-3.amazonaws.com
s3.ap-southeast-3.amazonaws.com
s3-accesspoint.ap-southeast-3.amazonaws.com
s3-object-lambda.ap-southeast-3.amazonaws.com
s3-website.ap-southeast-3.amazonaws.com
s3.dualstack.ap-southeast-4.amazonaws.com
s3-accesspoint.dualstack.ap-southeast-4.amazonaws.com
s3-website.dualstack.ap-southeast-4.amazonaws.com
s3.ap-southeast-4.amazonaws.com
s3-accesspoint.ap-southeast-4.amazonaws.com
s3-object-lambda.ap-southeast-4.amazonaws.com
s3-website.ap-southeast-4.amazonaws.com
s3.dualstack.ap-southeast-5.amazonaws.com
s3-accesspoint.dualstack.ap-southeast-5.amazonaws.com
s3-website.dualstack.ap-southeast-5.amazonaws.com
s3.ap-southeast-5.amazonaws.com
s3-accesspoint.ap-southeast-5.amazonaws.com
s3-deprecated.ap-southeast-5.amazonaws.com
s3-object-lambda.ap-southeast-5.amazonaws.com
s3-website.ap-southeast-5.amazonaws.com
s3.dualstack.ca-central-1.amazonaws.com
s3-accesspoint.dualstack.ca-central-1.amazonaws.com
s3-accesspoint-fips.dualstack.ca-central-1.amazonaws.com
s3-fips.dualstack.ca-central-1.amazonaws.com
s3-website.dualstack.ca-central-1.amazonaws.com
s3.ca-central-1.amazonaws.com
s3-accesspoint.ca-central-1.amazonaws.com
s3-accesspoint-fips.ca-central-1.amazonaws.com
s3-fips.ca-central-1.amazonaws.com
s3-object-lambda.ca-central-1.amazonaws.com
s3-website.ca-central-1.amazonaws.com
s3.dualstack.ca-west-1.amazonaws.com
s3-accesspoint.dualstack.ca-west-1.amazonaws.com
s3-accesspoint-fips.dualstack.ca-west-1.amazonaws.com
s3-fips.dualstack.ca-west-1.amazonaws.com
s3-website.dualstack.ca-west-1.amazonaws.com
s3.ca-west-1.amazonaws.com
s3-accesspoint.ca-west-1.amazonaws.com
s3-accesspoint-fips.ca-west-1.amazonaws.com
s3-fips.ca-west-1.amazonaws.com
s3-object-lambda.ca-west-1.amazonaws.com
s3-website.ca-west-1.amazonaws.com
s3.dualstack.eu-central-1.amazonaws.com
s3-accesspoint.dualstack.eu-central-1.amazonaws.com
s3-website.dualstack.eu-central-1.amazonaws.com
s3.eu-central-1.amazonaws.com
s3-accesspoint.eu-central-1.amazonaws.com
s3-object-lambda.eu-central-1.amazonaws.com
s3-website.eu-central-1.amazonaws.com
s3.dualstack.eu-central-2.amazonaws.com
s3-accesspoint.dualstack.eu-central-2.amazonaws.com
s3-website.dualstack.eu-central-2.amazonaws.com
s3.eu-central-2.amazonaws.com
s3-accesspoint.eu-central-2.amazonaws.com
s3-object-lambda.eu-central-2.amazonaws.com
s3-website.eu-central-2.amazonaws.com
s3.dualstack.eu-north-1.amazonaws.com
s3-accesspoint.dualstack.eu-north-1.amazonaws.com
s3.eu-north-1.amazonaws.com
s3-accesspoint.eu-north-1.amazonaws.com
s3-object-lambda.eu-north-1.amazonaws.com
s3-website.eu-north-1.amazonaws.com
s3.dualstack.eu-south-1.amazonaws.com
s3-accesspoint.dualstack.eu-south-1.amazonaws.com
s3-website.dualstack.eu-south-1.amazonaws.com
s3.eu-south-1.amazonaws.com
s3-accesspoint.eu-south-1.amazonaws.com
s3-object-lambda.eu-south-1.amazonaws.com
s3-website.eu-south-1.amazonaws.com
s3.dualstack.eu-south-2.amazonaws.com
s3-accesspoint.dualstack.eu-south-2.amazonaws.com
s3-website.dualstack.eu-south-2.amazonaws.com
s3.eu-south-2.amazonaws.com
s3-accesspoint.eu-south-2.amazonaws.com
s3-object-lambda.eu-south-2.amazonaws.com
s3-website.eu-south-2.amazonaws.com
s3.dualstack.eu-west-1.amazonaws.com
s3-accesspoint.dualstack.eu-west-1.amazonaws.com
s3-website.dualstack.eu-west-1.amazonaws.com
s3.eu-west-1.amazonaws.com
s3-accesspoint.eu-west-1.amazonaws.com
s3-deprecated.eu-west-1.amazonaws.com
s3-object-lambda.eu-west-1.amazonaws.com
s3-website.eu-west-1.amazonaws.com
s3.dualstack.eu-west-2.amazonaws.com
s3-accesspoint.dualstack.eu-west-2.amazonaws.com
s3.eu-west-2.amazonaws.com
s3-accesspoint.eu-west-2.amazonaws.com
s3-object-lambda.eu-west-2.amazonaws.com
s3-website.eu-west-2.amazonaws.com
s3.dualstack.eu-west-3.amazonaws.com
s3-accesspoint.dualstack.eu-west-3.amazonaws.com
s3-website.dualstack.eu-west-3.amazonaws.com
s3.eu-west-3.amazonaws.com
s3-accesspoint.eu-west-3.amazonaws.com
s3-object-lambda.eu-west-3.amazonaws.com
s3-website.eu-west-3.amazonaws.com
s3.dualstack.il-central-1.amazonaws.com
s3-accesspoint.dualstack.il-central-1.amazonaws.com
s3-website.dualstack.il-central-1.amazonaws.com
s3.il-central-1.amazonaws.com
s3-accesspoint.il-central-1.amazonaws.com
s3-object-lambda.il-central-1.amazonaws.com
s3-website.il-central-1.amazonaws.com
s3.dualstack.me-central-1.amazonaws.com
s3-accesspoint.dualstack.me-central-1.amazonaws.com
s3-website.dualstack.me-central-1.amazonaws.com
s3.me-central-1.amazonaws.com
s3-accesspoint.me-central-1.amazonaws.com
s3-object-lambda.me-central-1.amazonaws.com
s3-website.me-central-1.amazonaws.com
s3.dualstack.me-south-1.amazonaws.com
s3-accesspoint.dualstack.me-south-1.amazonaws.com
s3.me-south-1.amazonaws.com
s3-accesspoint.me-south-1.amazonaws.com
s3-object-lambda.me-south-1.amazonaws.com
s3-website.me-south-1.amazonaws.com
s3.amazonaws.com
s3-1.amazonaws.com
s3-ap-east-1.amazonaws.com
s3-ap-northeast-1.amazonaws.com
s3-ap-northeast-2.amazonaws.com
s3-ap-northeast-3.amazonaws.com
s3-ap-south-1.amazonaws.com
s3-ap-southeast-1.amazonaws.com
s3-ap-southeast-2.amazonaws.com
s3-ca-central-1.amazonaws.com
s3-eu-central-1.amazonaws.com
s3-eu-north-1.amazonaws.com
s3-eu-west-1.amazonaws.com
s3-eu-west-2.amazonaws.com
s3-eu-west-3.amazonaws.com
s3-external-1.amazonaws.com
s3-fips-us-gov-east-1.amazonaws.com
s3-fips-us-gov-west-1.amazonaws.com
mrap.accesspoint.s3-global.amazonaws.com
s3-me-south-1.amazonaws.com
s3-sa-east-1.amazonaws.com
s3-us-east-2.amazonaws.com
s3-us-gov-east-1.amazonaws.com
s3-us-gov-west-1.amazonaws.com
s3-us-west-1.amazonaws.com
s3-us-west-2.amazonaws.com
s3-website-ap-northeast-1.amazonaws.com
s3-website-ap-southeast-1.amazonaws.com
s3-website-ap-southeast-2.amazonaws.com
s3-website-eu-west-1.amazonaws.com
s3-website-sa-east-1.amazonaws.com
s3-website-us-east-1.amazonaws.com
s3-website-us-gov-west-1.amazonaws.com
s3-website-us-west-1.amazonaws.com
s3-website-us-west-2.amazonaws.com
s3.dualstack.sa-east-1.amazonaws.com
s3-accesspoint.dualstack.sa-east-1.amazonaws.com
s3-website.dualstack.sa-east-1.amazonaws.com
s3.sa-east-1.amazonaws.com
s3-accesspoint.sa-east-1.amazonaws.com
s3-object-lambda.sa-east-1.amazonaws.com
s3-website.sa-east-1.amazonaws.com
s3.dualstack.us-east-1.amazonaws.com
s3-accesspoint.dualstack.us-east-1.amazonaws.com
s3-accesspoint-fips.dualstack.us-east-1.amazonaws.com
s3-fips.dualstack.us-east-1.amazonaws.com
s3-website.dualstack.us-east-1.amazonaws.com
s3.us-east-1.amazonaws.com
s3-accesspoint.us-east-1.amazonaws.com
s3-accesspoint-fips.us-east-1.amazonaws.com
s3-deprecated.us-east-1.amazonaws.com
s3-fips.us-east-1.amazonaws.com
s3-object-lambda.us-east-1.amazonaws.com
s3-website.us-east-1.amazonaws.com
s3.dualstack.us-east-2.amazonaws.com
s3-accesspoint.dualstack.us-east-2.amazonaws.com
s3-accesspoint-fips.dualstack.us-east-2.amazonaws.com
s3-fips.dualstack.us-east-2.amazonaws.com
s3-website.dualstack.us-east-2.amazonaws.com
s3.us-east-2.amazonaws.com
s3-accesspoint.us-east-2.amazonaws.com
s3-accesspoint-fips.us-east-2.amazonaws.com
s3-deprecated.us-east-2.amazonaws.com
s3-fips.us-east-2.amazonaws.com
s3-object-lambda.us-east-2.amazonaws.com
s3-website.us-east-2.amazonaws.com
s3.dualstack.us-gov-east-1.amazonaws.com
s3-accesspoint.dualstack.us-gov-east-1.amazonaws.com
s3-accesspoint-fips.dualstack.us-gov-east-1.amazonaws.com
s3-fips.dualstack.us-gov-east-1.amazonaws.com
s3-website.dualstack.us-gov-east-1.amazonaws.com
s3.us-gov-east-1.amazonaws.com
s3-accesspoint.us-gov-east-1.amazonaws.com
s3-accesspoint-fips.us-gov-east-1.amazonaws.com
s3-fips.us-gov-east-1.amazonaws.com
s3-object-lambda.us-gov-east-1.amazonaws.com
s3-website.us-gov-east-1.amazonaws.com
s3.dualstack.us-gov-west-1.amazonaws.com
s3-accesspoint.dualstack.us-gov-west-1.amazonaws.com
s3-accesspoint-fips.dualstack.us-gov-west-1.amazonaws.com
s3-fips.dualstack.us-gov-west-1.amazonaws.com
s3-website.dualstack.us-gov-west-1.amazonaws.com
s3.us-gov-west-1.amazonaws.com
s3-accesspoint.us-gov-west-1.amazonaws.com
s3-accesspoint-fips.us-gov-west-1.amazonaws.com
s3-fips.us-gov-west-1.amazonaws.com
s3-object-lambda.us-gov-west-1.amazonaws.com
s3-website.us-gov-west-1.amazonaws.com
s3.dualstack.us-west-1.amazonaws.com
s3-accesspoint.dualstack.us-west-1.amazonaws.com
s3-accesspoint-fips.dualstack.us-west-1.amazonaws.com
s3-fips.dualstack.us-west-1.amazonaws.com
s3-website.dualstack.us-west-1.amazonaws.com
s3.us-west-1.amazonaws.com
s3-accesspoint.us-west-1.amazonaws.com
s3-accesspoint-fips.us-west-1.amazonaws.com
s3-fips.us-west-1.amazonaws.com
s3-object-lambda.us-west-1.amazonaws.com
s3-website.us-west-1.amazonaws.com
s3.dualstack.us-west-2.amazonaws.com
s3-accesspoint.dualstack.us-west-2.amazonaws.com
s3-accesspoint-fips.dualstack.us-west-2.amazonaws.com
s3-fips.dualstack.us-west-2.amazonaws.com
s3-website.dualstack.us-west-2.amazonaws.com
s3.us-west-2.amazonaws.com
s3-accesspoint.us-west-2.amazonaws.com
s3-accesspoint-fips.us-west-2.amazonaws.com
s3-deprecated.us-west-2.amazonaws.com
s3-fips.us-west-2.amazonaws.com
s3-object-lambda.us-west-2.amazonaws.com
s3-website.us-west-2.amazonaws.com
labeling.ap-northeast-1.sagemaker.aws
labeling.ap-northeast-2.sagemaker.aws
labeling.ap-south-1.sagemaker.aws
labeling.ap-southeast-1.sagemaker.aws
labeling.ap-southeast-2.sagemaker.aws
labeling.ca-central-1.sagemaker.aws
labeling.eu-central-1.sagemaker.aws
labeling.eu-west-1.sagemaker.aws
labeling.eu-west-2.sagemaker.aws
labeling.us-east-1.sagemaker.aws
labeling.us-east-2.sagemaker.aws
labeling.us-west-2.sagemaker.aws
notebook.af-south-1.sagemaker.aws
notebook.ap-east-1.sagemaker.aws
notebook.ap-northeast-1.sagemaker.aws
notebook.ap-northeast-2.sagemaker.aws
notebook.ap-northeast-3.sagemaker.aws
notebook.ap-south-1.sagemaker.aws
notebook.ap-south-2.sagemaker.aws
notebook.ap-southeast-1.sagemaker.aws
notebook.ap-southeast-2.sagemaker.aws
notebook.ap-southeast-3.sagemaker.aws
notebook.ap-southeast-4.sagemaker.aws
notebook.ca-central-1.sagemaker.aws
notebook-fips.ca-central-1.sagemaker.aws
notebook.ca-west-1.sagemaker.aws
notebook-fips.ca-west-1.sagemaker.aws
notebook.eu-central-1.sagemaker.aws
notebook.eu-central-2.sagemaker.aws
notebook.eu-north-1.sagemaker.aws
notebook.eu-south-1.sagemaker.aws
notebook.eu-south-2.sagemaker.aws
notebook.eu-west-1.sagemaker.aws
notebook.eu-west-2.sagemaker.aws
notebook.eu-west-3.sagemaker.aws
notebook.il-central-1.sagemaker.aws
notebook.me-central-1.sagemaker.aws
notebook.me-south-1.sagemaker.aws
notebook.sa-east-1.sagemaker.aws
notebook.us-east-1.sagemaker.aws
notebook-fips.us-east-1.sagemaker.aws
notebook.us-east-2.sagemaker.aws
notebook-fips.us-east-2.sagemaker.aws
notebook.us-gov-east-1.sagemaker.aws
notebook-fips.us-gov-east-1.sagemaker.aws
notebook.us-gov-west-1.sagemaker.aws
notebook-fips.us-gov-west-1.sagemaker.aws
notebook.us-west-1.sagemaker.aws
notebook-fips.us-west-1.sagemaker.aws
notebook.us-west-2.sagemaker.aws
notebook-fips.us-west-2.sagemaker.aws
notebook.cn-north-1.sagemaker.com.cn
notebook.cn-northwest-1.sagemaker.com.cn
studio.af-south-1.sagemaker.aws
studio.ap-east-1.sagemaker.aws
studio.ap-northeast-1.sagemaker.aws
studio.ap-northeast-2.sagemaker.aws
studio.ap-northeast-3.sagemaker.aws
studio.ap-south-1.sagemaker.aws
studio.ap-southeast-1.sagemaker.aws
studio.ap-southeast-2.sagemaker.aws
studio.ap-southeast-3.sagemaker.aws
studio.ca-central-1.sagemaker.aws
studio.eu-central-1.sagemaker.aws
studio.eu-central-2.sagemaker.aws
studio.eu-north-1.sagemaker.aws
studio.eu-south-1.sagemaker.aws
studio.eu-south-2.sagemaker.aws
studio.eu-west-1.sagemaker.aws
studio.eu-west-2.sagemaker.aws
studio.eu-west-3.sagemaker.aws
studio.il-central-1.sagemaker.aws
studio.me-central-1.sagemaker.aws
studio.me-south-1.sagemaker.aws
studio.sa-east-1.sagemaker.aws
studio.us-east-1.sagemaker.aws
studio.us-east-2.sagemaker.aws
studio.us-gov-east-1.sagemaker.aws
studio-fips.us-gov-east-1.sagemaker.aws
studio.us-gov-west-1.sagemaker.aws
studio-fips.us-gov-west-1.sagemaker.aws
studio.us-west-1.sagemaker.aws
studio.us-west-2.sagemaker.aws
studio.cn-north-1.sagemaker.com.cn
studio.cn-northwest-1.sagemaker.com.cn
*.experiments.sagemaker.aws
analytics-gateway.ap-northeast-1.amazonaws.com
analytics-gateway.ap-northeast-2.amazonaws.com
analytics-gateway.ap-south-1.amazonaws.com
analytics-gateway.ap-southeast-1.amazonaws.com
analytics-gateway.ap-southeast-2.amazonaws.com
analytics-gateway.eu-central-1.amazonaws.com
analytics-gateway.eu-west-1.amazonaws.com
analytics-gateway.us-east-1.amazonaws.com
analytics-gateway.us-east-2.amazonaws.com
analytics-gateway.us-west-2.amazonaws.com
amplifyapp.com
*.awsapprunner.com
webview-assets.aws-cloud9.af-south-1.amazonaws.com
vfs.cloud9.af-south-1.amazonaws.com
webview-assets.cloud9.af-south-1.amazonaws.com
webview-assets.aws-cloud9.ap-east-1.amazonaws.com
vfs.cloud9.ap-east-1.amazonaws.com
webview-assets.cloud9.ap-east-1.amazonaws.com
webview-assets.aws-cloud9.ap-northeast-1.amazonaws.com
vfs.cloud9.ap-northeast-1.amazonaws.com
webview-assets.cloud9.ap-northeast-1.amazonaws.com
webview-assets.aws-cloud9.ap-northeast-2.amazonaws.com
vfs.cloud9.ap-northeast-2.amazonaws.com
webview-assets.cloud9.ap-northeast-2.amazonaws.com
webview-assets.aws-cloud9.ap-northeast-3.amazonaws.com
vfs.cloud9.ap-northeast-3.amazonaws.com
webview-assets.cloud9.ap-northeast-3.amazonaws.com
webview-assets.aws-cloud9.ap-south-1.amazonaws.com
vfs.cloud9.ap-south-1.amazonaws.com
webview-assets.cloud9.ap-south-1.amazonaws.com
webview-assets.aws-cloud9.ap-southeast-1.amazonaws.com
vfs.cloud9.ap-southeast-1.amazonaws.com
webview-assets.cloud9.ap-southeast-1.amazonaws.com
webview-assets.aws-cloud9.ap-southeast-2.amazonaws.com
vfs.cloud9.ap-southeast-2.amazonaws.com
webview-assets.cloud9.ap-southeast-2.amazonaws.com
webview-assets.aws-cloud9.ca-central-1.amazonaws.com
vfs.cloud9.ca-central-1.amazonaws.com
webview-assets.cloud9.ca-central-1.amazonaws.com
webview-assets.aws-cloud9.eu-central-1.amazonaws.com
vfs.cloud9.eu-central-1.amazonaws.com
webview-assets.cloud9.eu-central-1.amazonaws.com
webview-assets.aws-cloud9.eu-north-1.amazonaws.com
vfs.cloud9.eu-north-1.amazonaws.com
webview-assets.cloud9.eu-north-1.amazonaws.com
webview-assets.aws-cloud9.eu-south-1.amazonaws.com
vfs.cloud9.eu-south-1.amazonaws.com
webview-assets.cloud9.eu-south-1.amazonaws.com
webview-assets.aws-cloud9.eu-west-1.amazonaws.com
vfs.cloud9.eu-west-1.amazonaws.com
webview-assets.cloud9.eu-west-1.amazonaws.com
webview-assets.aws-cloud9.eu-west-2.amazonaws.com
vfs.cloud9.eu-west-2.amazonaws.com
webview-assets.cloud9.eu-west-2.amazonaws.com
webview-assets.aws-cloud9.eu-west-3.amazonaws.com
vfs.cloud9.eu-west-3.amazonaws.com
webview-assets.cloud9.eu-west-3.amazonaws.com
webview-assets.aws-cloud9.il-central-1.amazonaws.com
vfs.cloud9.il-central-1.amazonaws.com
webview-assets.aws-cloud9.me-south-1.amazonaws.com
vfs.cloud9.me-south-1.amazonaws.com
webview-assets.cloud9.me-south-1.amazonaws.com
webview-assets.aws-cloud9.sa-east-1.amazonaws.com
vfs.cloud9.sa-east-1.amazonaws.com
webview-assets.cloud9.sa-east-1.amazonaws.com
webview-assets.aws-cloud9.us-east-1.amazonaws.com
vfs.cloud9.us-east-1.amazonaws.com
webview-assets.cloud9.us-east-1.amazonaws.com
webview-assets.aws-cloud9.us-east-2.amazonaws.com
vfs.cloud9.us-east-2.amazonaws.com
webview-assets.cloud9.us-east-2.amazonaws.com
webview-assets.aws-cloud9.us-west-1.amazonaws.com
vfs.cloud9.us-west-1.amazonaws.com
webview-assets.cloud9.us-west-1.amazonaws.com
webview-assets.aws-cloud9.us-west-2.amazonaws.com
vfs.cloud9.us-west-2.amazonaws.com
webview-assets.cloud9.us-west-2.amazonaws.com
awsapps.com
cn-north-1.eb.amazonaws.com.cn
cn-northwest-1.eb.amazonaws.com.cn
elasticbeanstalk.com
af-south-1.elasticbeanstalk.com
ap-east-1.elasticbeanstalk.com
ap-northeast-1.elasticbeanstalk.com
ap-northeast-2.elasticbeanstalk.com
ap-northeast-3.elasticbeanstalk.com
ap-south-1.elasticbeanstalk.com
ap-south-2.elasticbeanstalk.com
ap-southeast-1.elasticbeanstalk.com
ap-southeast-2.elasticbeanstalk.com
ap-southeast-3.elasticbeanstalk.com
ap-southeast-4.elasticbeanstalk.com
ap-southeast-5.elasticbeanstalk.com
ap-southeast-6.elasticbeanstalk.com
ap-southeast-7.elasticbeanstalk.com
ca-central-1.elasticbeanstalk.com
ca-west-1.elasticbeanstalk.com
eu-central-1.elasticbeanstalk.com
eu-central-2.elasticbeanstalk.com
eu-north-1.elasticbeanstalk.com
eu-south-1.elasticbeanstalk.com
eu-south-2.elasticbeanstalk.com
eu-west-1.elasticbeanstalk.com
eu-west-2.elasticbeanstalk.com
eu-west-3.elasticbeanstalk.com
il-central-1.elasticbeanstalk.com
me-central-1.elasticbeanstalk.com
me-south-1.elasticbeanstalk.com
sa-east-1.elasticbeanstalk.com
us-east-1.elasticbeanstalk.com
us-east-2.elasticbeanstalk.com
us-gov-east-1.elasticbeanstalk.com
us-gov-west-1.elasticbeanstalk.com
us-west-1.elasticbeanstalk.com
us-west-2.elasticbeanstalk.com
*.elb.amazonaws.com.cn
*.elb.amazonaws.com
awsglobalaccelerator.com
lambda-url.af-south-1.on.aws
lambda-url.ap-east-1.on.aws
lambda-url.ap-northeast-1.on.aws
lambda-url.ap-northeast-2.on.aws
lambda-url.ap-northeast-3.on.aws
lambda-url.ap-south-1.on.aws
lambda-url.ap-southeast-1.on.aws
lambda-url.ap-southeast-2.on.aws
lambda-url.ap-southeast-3.on.aws
lambda-url.ca-central-1.on.aws
lambda-url.eu-central-1.on.aws
lambda-url.eu-north-1.on.aws
lambda-url.eu-south-1.on.aws
lambda-url.eu-west-1.on.aws
lambda-url.eu-west-2.on.aws
lambda-url.eu-west-3.on.aws
lambda-url.me-south-1.on.aws
lambda-url.sa-east-1.on.aws
lambda-url.us-east-1.on.aws
lambda-url.us-east-2.on.aws
lambda-url.us-west-1.on.aws
lambda-url.us-west-2.on.aws
*.private.repost.aws
transfer-webapp.af-south-1.on.aws
transfer-webapp.ap-east-1.on.aws
transfer-webapp.ap-east-2.on.aws
transfer-webapp.ap-northeast-1.on.aws
transfer-webapp.ap-northeast-2.on.aws
transfer-webapp.ap-northeast-3.on.aws
transfer-webapp.ap-south-1.on.aws
transfer-webapp.ap-south-2.on.aws
transfer-webapp.ap-southeast-1.on.aws
transfer-webapp.ap-southeast-2.on.aws
transfer-webapp.ap-southeast-3.on.aws
transfer-webapp.ap-southeast-4.on.aws
transfer-webapp.ap-southeast-5.on.aws
transfer-webapp.ap-southeast-6.on.aws
transfer-webapp.ap-southeast-7.on.aws
transfer-webapp.ca-central-1.on.aws
transfer-webapp.ca-west-1.on.aws
transfer-webapp.eu-central-1.on.aws
transfer-webapp.eu-central-2.on.aws
transfer-webapp.eu-north-1.on.aws
transfer-webapp.eu-south-1.on.aws
transfer-webapp.eu-south-2.on.aws
transfer-webapp.eu-west-1.on.aws
transfer-webapp.eu-west-2.on.aws
transfer-webapp.eu-west-3.on.aws
transfer-webapp.il-central-1.on.aws
transfer-webapp.me-central-1.on.aws
transfer-webapp.me-south-1.on.aws
transfer-webapp.mx-central-1.on.aws
transfer-webapp.sa-east-1.on.aws
transfer-webapp.us-east-1.on.aws
transfer-webapp.us-east-2.on.aws
transfer-webapp.us-gov-east-1.on.aws
transfer-webapp-fips.us-gov-east-1.on.aws
transfer-webapp.us-gov-west-1.on.aws
transfer-webapp-fips.us-gov-west-1.on.aws
transfer-webapp.us-west-1.on.aws
transfer-webapp.us-west-2.on.aws
transfer-webapp.cn-north-1.on.amazonwebservices.com.cn
transfer-webapp.cn-northwest-1.on.amazonwebservices.com.cn
transfer-webapp.eusc-de-east-1.on.amazonwebservices.eu
eero.online
eero-stage.online
opentunnel.xyz
antagonist.cloud
claude.app
claudeusercontent.com
frame.claudeusercontent.com
apigee.io
panel.dev
siiites.com
int.apple
*.cloud.int.apple
*.r.cloud.int.apple
*.ap-north-1.r.cloud.int.apple
*.ap-south-1.r.cloud.int.apple
*.ap-south-2.r.cloud.int.apple
*.eu-central-1.r.cloud.int.apple
*.eu-north-1.r.cloud.int.apple
*.us-central-1.r.cloud.int.apple
*.us-central-2.r.cloud.int.apple
*.us-east-1.r.cloud.int.apple
*.us-east-2.r.cloud.int.apple
*.us-west-1.r.cloud.int.apple
*.us-west-2.r.cloud.int.apple
*.us-west-3.r.cloud.int.apple
appspacehosted.com
appspaceusercontent.com
appudo.net
appwrite.global
appwrite.network
*.appwrite.run
on-aptible.com
f5.si
arvanedge.ir
user.aseinet.ne.jp
gv.vc
d.gv.vc
user.party.eus
pimienta.org
poivron.org
potager.org
sweetpepper.org
myasustor.com
*.atlassian-3p.com
*.atlassian-3p-us-gov-mod.com
*.atlassian-isolated-3p.com
cdn.prod.atlassian-dev.net
myfritz.link
myfritz.net
*.awdev.ca
*.advisor.ws
ecommerce-shop.pl
b-data.io
balena-devices.com
base.ec
official.ec
buyshop.jp
fashionstore.jp
handcrafted.jp
kawaiishop.jp
supersale.jp
theshop.jp
shopselect.net
base.shop
beagleboard.io
bearblog.dev
*.beget.app
*.begetcdn.cloud
pages.gay
bnr.la
bitbucket.io
ship.place
blackbaudcdn.net
of.je
prod.page
square.site
bluebite.io
boomla.net
boutir.com
boxfuse.io
square7.ch
bplaced.com
bplaced.de
square7.de
bplaced.net
square7.net
brave.app
*.s.brave.app
brave.dev
*.s.brave.dev
brave.io
*.s.brave.io
shop.brendly.ba
shop.brendly.hr
shop.brendly.rs
browsersafetymark.io
radio.am
radio.fm
cdn.bubble.io
bubbleapps.io
manus.space
*.bwcloud-os-instance.de
cafjs.com
canva-apps.cn
canva-code.cn
my.canvasite.cn
khsj.cn
canva-apps.com
canva-hosted-embed.com
canvacode.com
rice-labs.com
canva.link
canva.run
my.canva.site
drr.ac
uwu.ai
carrd.co
crd.co
ju.mp
api.gov.uk
cdn77-storage.com
rsc.contentproxy9.cz
r.cdn77.net
cdn77-ssl.net
c.cdn77.org
rsc.cdn77.org
ssl.origin.cdn77-secure.org
za.bz
br.com
cn.com
de.com
eu.com
jpn.com
mex.com
ru.com
sa.com
uk.com
us.com
za.com
com.de
gb.net
hu.net
jp.net
se.net
uk.net
ae.org
com.se
cx.ua
discourse.diy
discourse.group
discourse.team
clerk.app
clerkstage.app
*.lcl.dev
*.lclstage.dev
*.stg.dev
*.stgstage.dev
cleverapps.cc
*.services.clever-cloud.com
cleverapps.io
cleverapps.tech
clickrising.net
cloudns.asia
cloudns.be
cloud-ip.biz
cloudns.biz
cloud-ip.cc
cloudns.cc
cloudns.ch
cloudns.cl
cloudns.club
abrdns.com
dnsabr.com
ip-ddns.com
cloudns.cx
cloudns.eu
cloudns.in
cloudns.info
ddns-ip.net
dns-cloud.net
dns-dynamic.net
cloudns.nz
cloudns.org
ip-dynamic.org
cloudns.ph
cloudns.pro
cloudns.pw
cloudns.us
c66.me
cloud66.ws
jdevcloud.com
wpdevcloud.com
cloudaccess.host
freesite.host
cloudaccess.net
cloudbeesusercontent.io
*.cloudera.site
cloudflare.app
cf-ipfs.com
cloudflare-ipfs.com
trycloudflare.com
pages.dev
r2.dev
workers.dev
cloudflare.net
cdn.cloudflare.net
cdn.cloudflareanycast.net
cdn.cloudflarecn.net
cdn.cloudflareglobal.net
cust.cloudscale.ch
objects.lpg.cloudscale.ch
objects.rma.cloudscale.ch
lpg.objectstorage.ch
rma.objectstorage.ch
cloudzyro.app
wnext.app
cnpy.gdn
*.otap.co
co.ca
co.com
sch.ac
dev.cv
store.cv
codeberg.page
codepen.app
codepen.dev
csb.app
preview.csb.app
co.nl
co.no
*.devinapps.com
webhosting.be
site.webhosting.be
prvw.eu
hosting-cluster.nl
site.hosting-cluster.nl
ctfcloud.net
convex.app
convex.cloud
eu-west-1.convex.cloud
us-east-1.convex.cloud
convex.site
eu-west-1.convex.site
us-east-1.convex.site
ac.ru
edu.ru
gov.ru
int.ru
mil.ru
corespeed.app
dyn.cosidns.de
dnsupdater.de
dynamisches-dns.de
internet-dns.de
l-o-g-i-n.de
dynamic-dns.info
feste-ip.net
knx-server.net
static-access.net
craft.me
realm.cz
cfolks.pl
cyon.link
cyon.site
biz.dk
co.dk
firm.dk
reg.dk
store.dk
dyndns.dappnode.io
builtwithdark.com
darklang.io
aws.databricksapps.com
*.azure.databricksapps.com
gcp.databricksapps.com
aws-gov.databricksapps.us
demo.datadetect.com
instance.datadetect.com
edgestack.me
dattolocal.com
dattorelay.com
dattoweb.com
mydatto.com
dattolocal.net
mydatto.net
ddnss.de
dyn.ddnss.de
dyndns.ddnss.de
dyn-ip24.de
dyndns1.de
home-webserver.de
dyn.home-webserver.de
myhome-server.de
ddnss.org
debian.net
definima.io
definima.net
deno.dev
deno-staging.dev
deno.net
sandbox.deno.net
deployagent.com
piebox.site
deployagent.space
dedyn.io
deuxfleurs.eu
deuxfleurs.page
*.at.ply.gg
d6.ply.gg
joinmc.link
playit.plus
*.at.playit.plus
with.playit.plus
icp0.io
*.raw.icp0.io
icp1.io
*.raw.icp1.io
opencloud.me
*.icp.net
caffeine.site
caffeine.xyz
mybox.company
intouch.email
mybox.me
mybox.page
dfirma.pl
dkonto.pl
you2.pl
ondigitalocean.app
*.digitaloceanspaces.com
qzz.io
us.kg
xx.kg
dpdns.org
discordsays.com
discordsez.com
jozi.biz
ccwu.cc
cc.cd
us.ci
de5.net
dnshome.at
resolve.bar
ddns.berlin
dnshome.cloud
ddnssec.de
dnshome.de
dyndnssec.de
heimdns.de
srvdns.de
dnshome.eu
dnshome.it
dyn.now
heimdns.online
ddns.wtf
docsflowy.site
online.th
shop.th
co.scot
me.scot
org.scot
drayddns.com
shoparena.pl
dreamhosters.com
durumis.com
duckdns.org
dy.fi
tunk.org
dyndns.biz
for-better.biz
for-more.biz
for-some.biz
for-the.biz
selfip.biz
webhop.biz
ftpaccess.cc
game-server.cc
myphotos.cc
scrapping.cc
blogdns.com
cechire.com
dnsalias.com
dnsdojo.com
doesntexist.com
dontexist.com
doomdns.com
dyn-o-saur.com
dynalias.com
dyndns-at-home.com
dyndns-at-work.com
dyndns-blog.com
dyndns-free.com
dyndns-home.com
dyndns-ip.com
dyndns-mail.com
dyndns-office.com
dyndns-pics.com
dyndns-remote.com
dyndns-server.com
dyndns-web.com
dyndns-wiki.com
dyndns-work.com
est-a-la-maison.com
est-a-la-masion.com
est-le-patron.com
est-mon-blogueur.com
from-ak.com
from-al.com
from-ar.com
from-ca.com
from-ct.com
from-dc.com
from-de.com
from-fl.com
from-ga.com
from-hi.com
from-ia.com
from-id.com
from-il.com
from-in.com
from-ks.com
from-ky.com
from-ma.com
from-md.com
from-mi.com
from-mn.com
from-mo.com
from-ms.com
from-mt.com
from-nc.com
from-nd.com
from-ne.com
from-nh.com
from-nj.com
from-nm.com
from-nv.com
from-oh.com
from-ok.com
from-or.com
from-pa.com
from-pr.com
from-ri.com
from-sc.com
from-sd.com
from-tn.com
from-tx.com
from-ut.com
from-va.com
from-vt.com
from-wa.com
from-wi.com
from-wv.com
from-wy.com
getmyip.com
gotdns.com
hobby-site.com
homelinux.com
homeunix.com
iamallama.com
is-a-anarchist.com
is-a-blogger.com
is-a-bookkeeper.com
is-a-bulls-fan.com
is-a-caterer.com
is-a-chef.com
is-a-conservative.com
is-a-cpa.com
is-a-cubicle-slave.com
is-a-democrat.com
is-a-designer.com
is-a-doctor.com
is-a-financialadvisor.com
is-a-geek.com
is-a-green.com
is-a-guru.com
is-a-hard-worker.com
is-a-hunter.com
is-a-landscaper.com
is-a-lawyer.com
is-a-liberal.com
is-a-libertarian.com
is-a-llama.com
is-a-musician.com
is-a-nascarfan.com
is-a-nurse.com
is-a-painter.com
is-a-personaltrainer.com
is-a-photographer.com
is-a-player.com
is-a-republican.com
is-a-rockstar.com
is-a-socialist.com
is-a-student.com
is-a-teacher.com
is-a-techie.com
is-a-therapist.com
is-an-accountant.com
is-an-actor.com
is-an-actress.com
is-an-anarchist.com
is-an-artist.com
is-an-engineer.com
is-an-entertainer.com
is-certified.com
is-gone.com
is-into-anime.com
is-into-cars.com
is-into-cartoons.com
is-into-games.com
is-leet.com
is-not-certified.com
is-slick.com
is-uberleet.com
is-with-theband.com
isa-geek.com
isa-hockeynut.com
issmarterthanyou.com
likes-pie.com
likescandy.com
neat-url.com
saves-the-whales.com
selfip.com
sells-for-less.com
sells-for-u.com
servebbs.com
simple-url.com
space-to-rent.com
teaches-yoga.com
writesthisblog.com
ath.cx
fuettertdasnetz.de
isteingeek.de
istmein.de
lebtimnetz.de
leitungsen.de
traeumtgerade.de
barrel-of-knowledge.info
barrell-of-knowledge.info
dyndns.info
for-our.info
groks-the.info
groks-this.info
here-for-more.info
knowsitall.info
selfip.info
webhop.info
forgot.her.name
forgot.his.name
at-band-camp.net
blogdns.net
broke-it.net
buyshouses.net
dnsalias.net
dnsdojo.net
does-it.net
dontexist.net
dynalias.net
dynathome.net
endofinternet.net
from-az.net
from-co.net
from-la.net
from-ny.net
gets-it.net
ham-radio-op.net
homeftp.net
homeip.net
homelinux.net
homeunix.net
in-the-band.net
is-a-chef.net
is-a-geek.net
isa-geek.net
kicks-ass.net
office-on-the.net
podzone.net
scrapper-site.net
selfip.net
sells-it.net
servebbs.net
serveftp.net
thruhere.net
webhop.net
merseine.nu
mine.nu
shacknet.nu
blogdns.org
blogsite.org
boldlygoingnowhere.org
dnsalias.org
dnsdojo.org
doesntexist.org
dontexist.org
doomdns.org
dvrdns.org
dynalias.org
dyndns.org
go.dyndns.org
home.dyndns.org
endofinternet.org
endoftheinternet.org
from-me.org
game-host.org
gotdns.org
hobby-site.org
homedns.org
homeftp.org
homelinux.org
homeunix.org
is-a-bruinsfan.org
is-a-candidate.org
is-a-celticsfan.org
is-a-chef.org
is-a-geek.org
is-a-knight.org
is-a-linux-user.org
is-a-patsfan.org
is-a-soxfan.org
is-found.org
is-lost.org
is-saved.org
is-very-bad.org
is-very-evil.org
is-very-good.org
is-very-nice.org
is-very-sweet.org
isa-geek.org
kicks-ass.org
misconfused.org
podzone.org
readmyblog.org
selfip.org
sellsyourhome.org
servebbs.org
serveftp.org
servegame.org
stuff-4-sale.org
webhop.org
better-than.tv
dyndns.tv
on-the-web.tv
worse-than.tv
is-by.us
land-4-sale.us
stuff-4-sale.us
dyndns.ws
mypets.ws
1cooldns.com
bumbleshrimp.com
ddnsfree.com
ddnsgeek.com
ddnsguru.com
dynuddns.com
dynuhosting.com
giize.com
gleeze.com
kozow.com
loseyourip.com
ooguy.com
pivohosting.com
theworkpc.com
wiredbladehosting.com
casacam.net
dynu.net
dynuddns.net
mysynology.net
opik.net
spryt.net
accesscam.org
camdvr.org
freeddns.org
mywire.org
roxa.org
webredirect.org
myddns.rocks
dynv6.net
e4.cz
easypanel.app
easypanel.host
*.ewp.live
twmail.cc
twmail.net
twmail.org
mymailer.com.tw
url.tw
at.emf.camp
rt.ht
elementor.cloud
elementor.cool
emergent.cloud
preview.emergentagent.com
emergent.host
mytuleap.com
tuleap-partners.com
encr.app
frontend.encr.app
encoreapi.com
lp.dev
api.lp.dev
objects.lp.dev
eu.encoway.cloud
eu.org
al.eu.org
asso.eu.org
at.eu.org
au.eu.org
be.eu.org
bg.eu.org
ca.eu.org
cd.eu.org
ch.eu.org
cn.eu.org
cy.eu.org
cz.eu.org
de.eu.org
dk.eu.org
edu.eu.org
ee.eu.org
es.eu.org
fi.eu.org
fr.eu.org
gr.eu.org
hr.eu.org
hu.eu.org
ie.eu.org
il.eu.org
in.eu.org
int.eu.org
is.eu.org
it.eu.org
jp.eu.org
kr.eu.org
lt.eu.org
lu.eu.org
lv.eu.org
me.eu.org
mk.eu.org
mt.eu.org
my.eu.org
net.eu.org
ng.eu.org
nl.eu.org
no.eu.org
nz.eu.org
pl.eu.org
pt.eu.org
ro.eu.org
ru.eu.org
se.eu.org
si.eu.org
sk.eu.org
tr.eu.org
uk.eu.org
us.eu.org
eurodir.ru
eu-1.evennode.com
eu-2.evennode.com
eu-3.evennode.com
eu-4.evennode.com
us-1.evennode.com
us-2.evennode.com
us-3.evennode.com
us-4.evennode.com
relay.evervault.app
relay.evervault.dev
exe.xyz
expo.app
on.expo.app
staging.expo.app
on.staging.expo.app
fspages.org
ru.net
adygeya.ru
bashkiria.ru
bir.ru
cbg.ru
com.ru
dagestan.ru
grozny.ru
kalmykia.ru
kustanai.ru
marine.ru
mordovia.ru
msk.ru
mytis.ru
nalchik.ru
nov.ru
pyatigorsk.ru
spb.ru
vladikavkaz.ru
vladimir.ru
abkhazia.su
adygeya.su
aktyubinsk.su
arkhangelsk.su
armenia.su
ashgabad.su
azerbaijan.su
balashov.su
bashkiria.su
bryansk.su
bukhara.su
chimkent.su
dagestan.su
east-kazakhstan.su
exnet.su
georgia.su
grozny.su
ivanovo.su
jambyl.su
kalmykia.su
kaluga.su
karacol.su
karaganda.su
karelia.su
khakassia.su
krasnodar.su
kurgan.su
kustanai.su
lenug.su
mangyshlak.su
mordovia.su
msk.su
murmansk.su
nalchik.su
navoi.su
north-kazakhstan.su
nov.su
obninsk.su
penza.su
pokrovsk.su
sochi.su
spb.su
tashkent.su
termez.su
togliatti.su
troitsk.su
tselinograd.su
tula.su
tuva.su
vladikavkaz.su
vladimir.su
vologda.su
channelsdvr.net
u.channelsdvr.net
edgecompute.app
fastly-edge.com
fastly-terrarium.com
freetls.fastly.net
map.fastly.net
a.prod.fastly.net
global.prod.fastly.net
a.ssl.fastly.net
b.ssl.fastly.net
global.ssl.fastly.net
fastlylb.net
map.fastlylb.net
*.user.fm
fastvps-server.com
fastvps.host
myfast.host
fastvps.site
myfast.space
conn.uk
copro.uk
hosp.uk
fedorainfracloud.org
fedorapeople.org
cloud.fedoraproject.org
app.os.fedoraproject.org
app.os.stg.fedoraproject.org
mydobiss.com
fh-muenster.io
payload.dev
figma.site
figma-gov.site
preview.site
filegear.me
hosted-by-files.com
firebaseapp.com
fldrv.com
on-fleek.app
flutterflow.app
sprites.app
fly.dev
e2b.app
framer.ai
framer.app
framercanvas.com
framer.media
framer.photos
framer.website
framer.wiki
*.0e.vc
freebox-os.com
freeboxos.com
fbx-os.fr
fbxos.fr
freebox-os.fr
freeboxos.fr
freedesktop.org
freemyip.com
*.frusky.de
wien.funkfeuer.at
daemon.asia
dix.asia
mydns.bz
0am.jp
0g0.jp
0j0.jp
0t0.jp
mydns.jp
pgw.jp
wjg.jp
keyword-on.net
live-on.net
server-on.net
mydns.tw
mydns.vc
*.futurecms.at
*.ex.futurecms.at
*.in.futurecms.at
futurehosting.at
futuremailing.at
*.ex.ortsinfo.at
*.kunden.ortsinfo.at
*.statics.cloud
gadget.app
gadget.host
campaign.gov.uk
service.gov.uk
independent-commission.uk
independent-inquest.uk
independent-inquiry.uk
independent-panel.uk
independent-review.uk
public-inquiry.uk
royal-commission.uk
gehirn.ne.jp
usercontent.jp
gentapps.com
gentlentapis.com
cdn-edges.net
gsj.bz
gitbook.io
github.app
githubusercontent.com
githubpreview.dev
github.io
gitlab.io
gitpage.si
glideos.app
nog.community
co.ro
shop.ro
lolipop.io
angry.jp
babyblue.jp
babymilk.jp
backdrop.jp
bambina.jp
bitter.jp
blush.jp
boo.jp
boy.jp
boyfriend.jp
but.jp
candypop.jp
capoo.jp
catfood.jp
cheap.jp
chicappa.jp
chillout.jp
chips.jp
chowder.jp
chu.jp
ciao.jp
cocotte.jp
coolblog.jp
cranky.jp
cutegirl.jp
daa.jp
deca.jp
deci.jp
digick.jp
egoism.jp
fakefur.jp
fem.jp
flier.jp
floppy.jp
fool.jp
frenchkiss.jp
girlfriend.jp
girly.jp
gloomy.jp
gonna.jp
greater.jp
hacca.jp
heavy.jp
her.jp
hiho.jp
hippy.jp
holy.jp
hungry.jp
icurus.jp
itigo.jp
jellybean.jp
kikirara.jp
kill.jp
kilo.jp
kuron.jp
littlestar.jp
lolipopmc.jp
lolitapunk.jp
lomo.jp
lovepop.jp
lovesick.jp
main.jp
mods.jp
mond.jp
mongolian.jp
moo.jp
namaste.jp
nikita.jp
nobushi.jp
noor.jp
oops.jp
parallel.jp
parasite.jp
pecori.jp
peewee.jp
penne.jp
pepper.jp
perma.jp
pigboat.jp
pinoko.jp
punyu.jp
pupu.jp
pussycat.jp
pya.jp
raindrop.jp
readymade.jp
sadist.jp
schoolbus.jp
secret.jp
staba.jp
stripper.jp
sub.jp
sunnyday.jp
thick.jp
tonkotsu.jp
under.jp
upper.jp
velvet.jp
verse.jp
versus.jp
vivian.jp
watson.jp
weblike.jp
whitesnow.jp
zombie.jp
heteml.net
vibehost.space
graphic.design
goip.de
*.hosted.app
*.run.app
*.mtls.run.app
web.app
*.0emm.com
appspot.com
*.r.appspot.com
blogspot.com
codespot.com
googleapis.com
googlecode.com
pagespeedmobilizer.com
withgoogle.com
withyoutube.com
*.gateway.dev
cloud.goog
translate.goog
*.usercontent.goog
cloudfunctions.net
cloud.run
ai.studio
goupile.fr
pymnt.uk
gov.de
gov.nl
grafana-dev.net
grayjayleagues.com
grebedoc.dev
g\xFCnstigbestellen.de
g\xFCnstigliefern.de
gv.uy
hackclub.app
h\xE4kkinen.fi
hashbang.sh
hasura.app
hasura-app.io
hatenablog.com
hatenadiary.com
hateblo.jp
hatenablog.jp
hatenadiary.jp
hatenadiary.org
pages.it.hs-heilbronn.de
pages-research.it.hs-heilbronn.de
heiyu.space
helioho.st
heliohost.us
hepforge.org
onhercules.app
hercules-app.com
hercules-dev.com
here.now
herokuapp.com
*.compute.herokuapp.com
heyflow.page
heyflow.site
ravendb.cloud
ravendb.community
development.run
ravendb.run
hidns.co
hidns.vip
homesklep.pl
*.kin.one
*.id.pub
*.kin.pub
seprox.hooc.me
hoplix.shop
orx.biz
biz.ng
co.biz.ng
dl.biz.ng
go.biz.ng
lg.biz.ng
on.biz.ng
col.ng
firm.ng
gen.ng
ltd.ng
ngo.ng
plc.ng
hstgr.cloud
hostyhosting.io
hf.space
static.hf.space
hypernode.io
iobb.net
co.cz
*.moonscale.io
moonscale.net
gr.com
iki.fi
ibxos.it
iliadboxos.it
imagine.diy
imagine-proxy.work
smushcdn.com
wphostedmail.com
wpmucdn.com
tempurl.host
wpmudev.host
dyn-berlin.de
in-berlin.de
in-brb.de
in-butter.de
in-dsl.de
in-vpn.de
in-dsl.net
in-vpn.net
in-dsl.org
in-vpn.org
oninferno.net
info.cx
ac.leg.br
al.leg.br
am.leg.br
ap.leg.br
ba.leg.br
ce.leg.br
df.leg.br
es.leg.br
go.leg.br
ma.leg.br
mg.leg.br
ms.leg.br
mt.leg.br
pa.leg.br
pb.leg.br
pe.leg.br
pi.leg.br
pr.leg.br
rj.leg.br
rn.leg.br
ro.leg.br
rr.leg.br
rs.leg.br
sc.leg.br
se.leg.br
sp.leg.br
to.leg.br
pixolino.com
na4u.ru
botdash.app
botdash.dev
botdash.gg
botdash.net
botda.sh
botdash.xyz
online-server.cloud
apps-1and1.com
live-website.com
webspace-host.com
apps-1and1.net
websitebuilder.online
app-ionos.space
iopsys.se
*.inbrowser.dev
*.dweb.link
*.inbrowser.link
ipifony.net
home64.de
ipv64.de
ipv64.net
iqhs.pl
ir.md
is-a-good.dev
iservschule.de
mein-iserv.de
schuldock.de
schulplattform.de
schulserver.de
test-iserv.de
iserv.dev
iserv.host
ispmanager.name
mel.cloudlets.com.au
cloud.interhostsolutions.be
alp1.ae.flow.ch
appengine.flow.ch
es-1.axarnet.cloud
diadem.cloud
vip.jelastic.cloud
jele.cloud
it1.eur.aruba.jenv-aruba.cloud
it1.jenv-aruba.cloud
keliweb.cloud
cs.keliweb.cloud
oxa.cloud
tn.oxa.cloud
uk.oxa.cloud
primetel.cloud
uk.primetel.cloud
ca.reclaim.cloud
uk.reclaim.cloud
us.reclaim.cloud
ch.trendhosting.cloud
de.trendhosting.cloud
jele.club
dopaas.com
paas.hosted-by-previder.com
rag-cloud.hosteur.com
rag-cloud-ch.hosteur.com
jcloud.ik-server.com
jcloud-ver-jpc.ik-server.com
demo.jelastic.com
paas.massivegrid.com
jed.wafaicloud.com
ryd.wafaicloud.com
j.scaleforce.com.cy
jelastic.dogado.eu
fi.cloudplatform.fi
jele.host
mircloud.host
paas.beebyte.io
sekd1.beebyteapp.io
jele.io
jc.neen.it
jcloud.kz
cloudjiffy.net
fra1-de.cloudjiffy.net
west1-us.cloudjiffy.net
jls-sto1.elastx.net
jls-sto2.elastx.net
jls-sto3.elastx.net
fr-1.paas.massivegrid.net
lon-1.paas.massivegrid.net
lon-2.paas.massivegrid.net
ny-1.paas.massivegrid.net
ny-2.paas.massivegrid.net
sg-1.paas.massivegrid.net
jelastic.saveincloud.net
nordeste-idc.saveincloud.net
j.scaleforce.net
sdscloud.pl
unicloud.pl
mircloud.ru
enscaled.sg
jele.site
jelastic.team
orangecloud.tn
j.layershift.co.uk
phx.enscaled.us
mircloud.us
myjino.ru
*.hosting.myjino.ru
*.landing.myjino.ru
*.spectrum.myjino.ru
*.vps.myjino.ru
jote.cloud
jotelulu.cloud
eu1-plenit.com
la1-plenit.com
us1-plenit.com
webadorsite.com
jouwweb.site
js.org
elastic.k2.cloud
lb.ru-msk.k2.cloud
s3.ru-msk.k2.cloud
website.ru-msk.k2.cloud
lb.ru-spb.k2.cloud
s3.ru-spb.k2.cloud
website.ru-spb.k2.cloud
s3.k2.cloud
website.k2.cloud
kaas.gg
khplay.nl
kapsi.fi
kdns.fr
ezproxy.kuleuven.be
kuleuven.cloud
keenetic.io
keenetic.link
keenetic.name
keenetic.pro
ae.kg
keymachine.de
kiloapps.ai
kiloapps.io
kinghost.net
uni5.net
koobin.events
webthings.io
krellian.net
co.de
shiptoday.app
shiptoday.build
laravel.cloud
on-forge.com
on-vapor.com
*.eth.limo
*.eth.link
git-repos.de
lcube-server.de
svn-repos.de
leadpages.co
lpages.co
lpusercontent.com
leapcell.app
leapcell.dev
leapcell.online
liara.run
iran.liara.run
libp2p.direct
runcontainers.dev
co.business
co.education
co.events
co.financial
co.network
co.place
co.technology
linkyard-cloud.ch
linkyard.cloud
linkyhost.page
members.linode.com
*.nodebalancer.linode.com
*.linodeobjects.com
ip.linodeusercontent.com
we.bs
filegear-sg.me
ggff.net
*.user.localcert.dev
localtonet.com
*.localto.net
lodz.pl
pabianice.pl
plock.pl
sieradz.pl
skierniewice.pl
zgierz.pl
loginline.app
loginline.dev
loginline.io
loginline.services
loginline.site
lohmus.me
lovable.app
auth.lovable.app
lovableproject.com
lovable.run
lovable.sh
krasnik.pl
leczna.pl
lubartow.pl
lublin.pl
poniatowa.pl
swidnik.pl
glug.org.uk
lug.org.uk
lugs.org.uk
barsy.bg
barsy.club
barsycenter.com
barsyonline.com
barsy.de
barsy.dev
barsy.eu
barsy.gr
barsy.in
barsy.info
barsy.io
barsy.me
barsy.menu
barsyonline.menu
barsy.mobi
barsy.net
barsy.online
barsy.org
barsy.pro
barsy.pub
barsy.ro
barsy.rs
barsy.shop
barsyonline.shop
barsy.site
barsy.store
barsy.support
barsy.uk
barsy.co.uk
barsyonline.co.uk
*.lutrausercontent.com
luyani.app
luyani.net
*.magentosite.cloud
magicpatterns.app
magicpatternsapp.com
hb.cldmail.ru
matlab.cloud
modelscape.com
mwcloudnonprod.com
polyspace.com
mayfirst.info
mcdir.me
mcdir.ru
vps.mcdir.ru
mcpre.ru
mediatech.by
mediatech.dev
hra.health
medusajs.app
miniserver.com
memset.net
messerli.app
atmeta.com
apps.fbsbx.com
*.metaaiusercontent.com
*.cloud.metacentrum.cz
custom.metacentrum.cz
flt.cloud.muni.cz
usr.cloud.muni.cz
meteorapp.com
eu.meteorapp.com
co.pl
*.azurecontainer.io
azure-api.net
azure-mobile.net
azureedge.net
azurefd.net
azurestaticapps.net
1.azurestaticapps.net
2.azurestaticapps.net
3.azurestaticapps.net
4.azurestaticapps.net
5.azurestaticapps.net
6.azurestaticapps.net
7.azurestaticapps.net
centralus.azurestaticapps.net
eastasia.azurestaticapps.net
eastus2.azurestaticapps.net
westeurope.azurestaticapps.net
westus2.azurestaticapps.net
azurewebsites.net
australiacentral-01.azurewebsites.net
australiacentral2-01.azurewebsites.net
australiaeast-01.azurewebsites.net
australiasoutheast-01.azurewebsites.net
austriaeast-01.azurewebsites.net
belgiumcentral-01.azurewebsites.net
brazilsouth-01.azurewebsites.net
brazilsoutheast-01.azurewebsites.net
canadacentral-01.azurewebsites.net
canadaeast-01.azurewebsites.net
centralindia-01.azurewebsites.net
centralus-01.azurewebsites.net
centraluseuap-01.azurewebsites.net
chilecentral-01.azurewebsites.net
denmarkeast-01.azurewebsites.net
eastasia-01.azurewebsites.net
eastasiastage-01.azurewebsites.net
eastus-01.azurewebsites.net
eastus2-01.azurewebsites.net
eastus2euap-01.azurewebsites.net
eastus3-01.azurewebsites.net
francecentral-01.azurewebsites.net
francesouth-01.azurewebsites.net
germanynorth-01.azurewebsites.net
germanywestcentral-01.azurewebsites.net
indiasouthcentral-01.azurewebsites.net
indonesiacentral-01.azurewebsites.net
israelcentral-01.azurewebsites.net
israelnorthwest-01.azurewebsites.net
italynorth-01.azurewebsites.net
japaneast-01.azurewebsites.net
japanwest-01.azurewebsites.net
jioindiacentral-01.azurewebsites.net
jioindiawest-01.azurewebsites.net
koreacentral-01.azurewebsites.net
koreasouth-01.azurewebsites.net
malaysiawest-01.azurewebsites.net
mexicocentral-01.azurewebsites.net
newzealandnorth-01.azurewebsites.net
northcentralus-01.azurewebsites.net
northcentralusstage-01.azurewebsites.net
northeastus5-01.azurewebsites.net
northeurope-01.azurewebsites.net
norwayeast-01.azurewebsites.net
norwaywest-01.azurewebsites.net
*.p.azurewebsites.net
polandcentral-01.azurewebsites.net
qatarcentral-01.azurewebsites.net
southafricanorth-01.azurewebsites.net
southafricawest-01.azurewebsites.net
southcentralus-01.azurewebsites.net
southcentralus2-01.azurewebsites.net
southeastasia-01.azurewebsites.net
southeastus5-01.azurewebsites.net
southindia-01.azurewebsites.net
spaincentral-01.azurewebsites.net
swedencentral-01.azurewebsites.net
swedensouth-01.azurewebsites.net
switzerlandnorth-01.azurewebsites.net
switzerlandwest-01.azurewebsites.net
taiwannorth-01.azurewebsites.net
taiwannorthwest-01.azurewebsites.net
uaecentral-01.azurewebsites.net
uaenorth-01.azurewebsites.net
uksouth-01.azurewebsites.net
ukwest-01.azurewebsites.net
westcentralus-01.azurewebsites.net
westeurope-01.azurewebsites.net
westindia-01.azurewebsites.net
westus-01.azurewebsites.net
westus2-01.azurewebsites.net
westus3-01.azurewebsites.net
cloudapp.net
trafficmanager.net
blob.core.usgovcloudapi.net
file.core.usgovcloudapi.net
web.core.usgovcloudapi.net
servicebus.usgovcloudapi.net
usgovcloudapp.net
usgovtrafficmanager.net
blob.core.windows.net
file.core.windows.net
web.core.windows.net
servicebus.windows.net
azure-api.us
azurewebsites.us
routingthecloud.com
sn.mynetname.net
routingthecloud.net
routingthecloud.org
same-app.com
same-preview.com
csx.cc
miren.app
miren.systems
mydbserver.com
webspaceconfig.de
mittwald.info
mittwaldserver.info
typo3server.info
project.space
mkm.fan
mocha.app
mochausercontent.com
mocha-sandbox.dev
modelence.app
cloud.modelence.app
sandbox.modelence.app
modx.dev
bmoattachments.org
net.ru
org.ru
pp.ru
my.be
hostedpi.com
caracal.mythic-beasts.com
customer.mythic-beasts.com
fentiger.mythic-beasts.com
lynx.mythic-beasts.com
ocelot.mythic-beasts.com
oncilla.mythic-beasts.com
onza.mythic-beasts.com
sphinx.mythic-beasts.com
vs.mythic-beasts.com
x.mythic-beasts.com
yali.mythic-beasts.com
cust.retrosnub.co.uk
ui.nabu.casa
kr.object.fin-ncloudstorage.com
s3-website.kr.object.fin-ncloudstorage.com
kr.object.private.fin-ncloudstorage.com
kr.gov-ncloudstorage.com
kr-private.gov-ncloudstorage.com
kr.object.gov-ncloudstorage.com
s3-website.kr.object.gov-ncloudstorage.com
krs.object.gov-ncloudstorage.com
s3-website.krs.object.gov-ncloudstorage.com
kr.object.private.gov-ncloudstorage.com
krs.object.private.gov-ncloudstorage.com
kr.objectstorage.ncloud.com
sg.objectstorage.ncloud.com
kr.ncloudstorage.com
kr-naver.ncloudstorage.com
kr-naver-dev.ncloudstorage.com
kr-private.ncloudstorage.com
de.object.ncloudstorage.com
s3-website.de.object.ncloudstorage.com
kr.object.ncloudstorage.com
s3-website.kr.object.ncloudstorage.com
sg.object.ncloudstorage.com
s3-website.sg.object.ncloudstorage.com
us.object.ncloudstorage.com
s3-website.us.object.ncloudstorage.com
kr.object.private.ncloudstorage.com
sg.object.private.ncloudstorage.com
kr.website.ncloudstorage.com
kr-naver.website.ncloudstorage.com
kr-naver-dev.website.ncloudstorage.com
jp.object.ncpstorage.com
jp.jp4.object.ncpstorage.com
jp.jp5.object.ncpstorage.com
kr.object.ncpstorage.com
s3-website-jp.object.ncpstorage.com
jp.object.private.ncpstorage.com
jp.jp4.object.private.ncpstorage.com
jp.jp5.object.private.ncpstorage.com
kr.object.private.ncpstorage.com
needle.run
co.site
cloud.nospamproxy.com
o365.cloud.nospamproxy.com
netlib.re
netlify.app
4u.com
nfshost.com
ipfs.nftstorage.link
ngo.us
ngrok.app
ngrok-free.app
ngrok.dev
ngrok-free.dev
ngrok.io
ap.ngrok.io
au.ngrok.io
eu.ngrok.io
in.ngrok.io
jp.ngrok.io
sa.ngrok.io
us.ngrok.io
ngrok.pizza
ngrok.pro
torun.pl
nh-serv.co.uk
nimsite.uk
mmafan.biz
myftp.biz
no-ip.biz
no-ip.ca
fantasyleague.cc
gotdns.ch
3utilities.com
blogsyte.com
ciscofreak.com
damnserver.com
ddnsking.com
ditchyourip.com
dnsiskinky.com
dynns.com
geekgalaxy.com
health-carereform.com
homesecuritymac.com
homesecuritypc.com
myactivedirectory.com
mysecuritycamera.com
myvnc.com
net-freaks.com
onthewifi.com
point2this.com
quicksytes.com
securitytactics.com
servebeer.com
servecounterstrike.com
serveexchange.com
serveftp.com
servegame.com
servehalflife.com
servehttp.com
servehumour.com
serveirc.com
servemp3.com
servep2p.com
servepics.com
servequake.com
servesarcasm.com
stufftoread.com
unusualperson.com
workisboring.com
dvrcam.info
ilovecollege.info
no-ip.info
brasilia.me
ddns.me
dnsfor.me
hopto.me
loginto.me
noip.me
webhop.me
bounceme.net
ddns.net
eating-organic.net
mydissent.net
myeffect.net
mymediapc.net
mypsx.net
mysecuritycamera.net
nhlfan.net
no-ip.net
pgafan.net
privatizehealthinsurance.net
redirectme.net
serveblog.net
serveminecraft.net
sytes.net
cable-modem.org
collegefan.org
couchpotatofries.org
hopto.org
mlbfan.org
myftp.org
mysecuritycamera.org
nflfan.org
no-ip.org
read-books.org
ufcfan.org
zapto.org
no-ip.co.uk
golffan.us
noip.us
pointto.us
stage.nodeart.io
*.developer.app
noop.app
*.northflank.app
*.build.run
*.code.run
*.database.run
*.migration.run
aberdeen.wa.us
bainbridge-isl.wa.us
bellevue.wa.us
bremerton.wa.us
centralia.wa.us
chehalis.wa.us
forks.wa.us
gig-harbor.wa.us
hoquiam.wa.us
keyport.wa.us
kingston.wa.us
olympia.wa.us
port-angeles.wa.us
port-ludlow.wa.us
port-orchard.wa.us
port-townsend.wa.us
poulsbo.wa.us
redmond.wa.us
renton.wa.us
sea.wa.us
seattle.wa.us
sequim.wa.us
shelton.wa.us
silverdale.wa.us
yarrow-point.wa.us
noticeable.news
notion.site
dnsking.ch
mypi.co
myiphost.com
forumz.info
soundcast.me
tcp4.me
dnsup.net
hicam.net
now-dns.net
ownip.net
vpndns.net
dynserv.org
now-dns.org
x443.pw
ntdll.top
freeddns.us
nsupdate.info
nerdpol.ovh
prvcy.page
observablehq.cloud
static.observableusercontent.com
omg.lol
cloudycluster.net
omniwe.site
123webseite.at
123website.be
simplesite.com.br
123website.ch
simplesite.com
123webseite.de
123hjemmeside.dk
123miweb.es
123kotisivu.fi
123siteweb.fr
simplesite.gr
123homepage.it
123website.lu
123website.nl
123hjemmeside.no
service.one
website.one
simplesite.pl
123paginaweb.pt
123minsida.se
onid.ca
is-a-fullstack.dev
is-cool.dev
is-not-a.dev
localplayer.dev
is-local.org
opensocial.site
*.oaiusercontent.com
chatgpt.site
opencraft.hosting
16-b.it
32-b.it
64-b.it
orsites.com
operaunite.com
*.customer-oci.com
*.oci.customer-oci.com
*.ocp.customer-oci.com
*.ocs.customer-oci.com
*.oraclecloudapps.com
*.oraclegovcloudapps.com
*.oraclegovcloudapps.uk
tech.orange
can.re
authgear-staging.com
authgearapps.com
outsystemscloud.com
*.hosting.ovh.net
*.webpaas.ovh.net
ownprovider.com
own.pm
*.owo.codes
ox.rs
oy.lc
pagelemon.dev
pgfog.com
gotpantheon.com
pantheonsite.io
*.paywhirl.com
*.xmit.co
xmit.dev
madethis.site
srv.us
gh.srv.us
gl.srv.us
mypep.link
pplx.app
forgeblocks.com
id.forgerock.io
support.site
on-web.fr
*.upsun.app
upsunapp.com
ent.platform.sh
eu.platform.sh
us.platform.sh
*.platformsh.site
*.tst.site
playcode.site
pley.games
onporter.run
co.bn
postman-echo.com
pstmn.io
mock.pstmn.io
httpbin.org
prequalifyme.today
xen.prgmr.com
priv.at
c01.kr
eliv-api.kr
eliv-cdn.kr
eliv-dns.kr
mmv.kr
vki.kr
dev.project-study.com
platter-app.dev
e.id
chirurgiens-dentistes-en-france.fr
byen.site
nyc.mn
*.cn.st
pubtls.org
puter.app
puter.site
puter.work
pythonanywhere.com
eu.pythonanywhere.com
qa2.com
qcx.io
*.sys.qcx.io
myqnapcloud.cn
mycloudnas.com
mynascloud.com
myqnapcloud.com
qoto.io
qualifioapp.com
ladesk.com
*.qualyhqpartner.com
*.qualyhqportal.com
qbuser.com
*.quipelements.com
vapor.cloud
vaporcloud.io
rackmaze.com
rackmaze.net
cloudsite.builders
myradweb.net
servername.us
web.in
in.net
myrdbx.io
site.rb-hosting.io
up.railway.app
*.on-rancher.cloud
*.on-k3s.io
*.on-rio.io
ravpage.co.il
readthedocs-hosted.com
readthedocs.io
rwx.run
rhcloud.com
instances.spawn.cc
*.clusters.rdpa.co
*.srvrless.rdpa.co
onrender.com
app.render.com
replit.app
id.replit.app
firewalledreplit.co
id.firewalledreplit.co
repl.co
id.repl.co
*.replit.dev
*.teams.replit.dev
repl.run
resindevice.io
devices.resinstaging.io
retool.app
adimo.co.uk
itcouldbewor.se
aus.basketball
nz.basketball
subsc-pay.com
subsc-pay.net
git-pages.rit.edu
rocketpreview.app
*.builtwithrocket.new
rocky.page
rub.de
ruhr-uni-bochum.de
io.noc.ruhr-uni-bochum.de
\u0431\u0438\u0437.\u0440\u0443\u0441
\u043A\u043E\u043C.\u0440\u0443\u0441
\u043A\u0440\u044B\u043C.\u0440\u0443\u0441
\u043C\u0438\u0440.\u0440\u0443\u0441
\u043C\u0441\u043A.\u0440\u0443\u0441
\u043E\u0440\u0433.\u0440\u0443\u0441
\u0441\u0430\u043C\u0430\u0440\u0430.\u0440\u0443\u0441
\u0441\u043E\u0447\u0438.\u0440\u0443\u0441
\u0441\u043F\u0431.\u0440\u0443\u0441
\u044F.\u0440\u0443\u0441
ras.ru
nyat.app
180r.com
dojin.com
sakuratan.com
sakuraweb.com
x0.com
2-d.jp
bona.jp
crap.jp
daynight.jp
eek.jp
flop.jp
halfmoon.jp
jeez.jp
matrix.jp
mimoza.jp
ivory.ne.jp
mail-box.ne.jp
mints.ne.jp
mokuren.ne.jp
opal.ne.jp
sakura.ne.jp
sumomo.ne.jp
topaz.ne.jp
netgamers.jp
nyanta.jp
o0o0.jp
rdy.jp
rgr.jp
rulez.jp
s3.isk01.sakurastorage.jp
s3.isk02.sakurastorage.jp
saloon.jp
sblo.jp
skr.jp
tank.jp
uh-oh.jp
undo.jp
rs.webaccel.jp
user.webaccel.jp
websozai.jp
xii.jp
squares.net
jpn.org
kirara.st
x0.to
from.tv
sakura.tv
*.builder.code.com
*.dev-builder.code.com
*.stg-builder.code.com
*.001.test.code-builder-stg.platform.salesforce.com
*.aa.crm.dev
*.ab.crm.dev
*.ac.crm.dev
*.ad.crm.dev
*.ae.crm.dev
*.af.crm.dev
*.ci.crm.dev
*.d.crm.dev
*.pa.crm.dev
*.pb.crm.dev
*.pc.crm.dev
*.pd.crm.dev
*.pe.crm.dev
*.pf.crm.dev
*.w.crm.dev
*.wa.crm.dev
*.wb.crm.dev
*.wc.crm.dev
*.wd.crm.dev
*.we.crm.dev
*.wf.crm.dev
sandcats.io
sanity.run
sanity.studio
sav.case
logoip.com
logoip.de
fr-par-1.baremetal.scw.cloud
fr-par-2.baremetal.scw.cloud
nl-ams-1.baremetal.scw.cloud
cockpit.fr-par.scw.cloud
ddl.fr-par.scw.cloud
dtwh.fr-par.scw.cloud
fnc.fr-par.scw.cloud
functions.fnc.fr-par.scw.cloud
ifr.fr-par.scw.cloud
k8s.fr-par.scw.cloud
nodes.k8s.fr-par.scw.cloud
kafk.fr-par.scw.cloud
mgdb.fr-par.scw.cloud
rdb.fr-par.scw.cloud
s3.fr-par.scw.cloud
s3-website.fr-par.scw.cloud
scbl.fr-par.scw.cloud
whm.fr-par.scw.cloud
priv.instances.scw.cloud
pub.instances.scw.cloud
k8s.scw.cloud
cockpit.nl-ams.scw.cloud
ddl.nl-ams.scw.cloud
dtwh.nl-ams.scw.cloud
ifr.nl-ams.scw.cloud
k8s.nl-ams.scw.cloud
nodes.k8s.nl-ams.scw.cloud
kafk.nl-ams.scw.cloud
mgdb.nl-ams.scw.cloud
rdb.nl-ams.scw.cloud
s3.nl-ams.scw.cloud
s3-website.nl-ams.scw.cloud
scbl.nl-ams.scw.cloud
whm.nl-ams.scw.cloud
cockpit.pl-waw.scw.cloud
ddl.pl-waw.scw.cloud
dtwh.pl-waw.scw.cloud
ifr.pl-waw.scw.cloud
k8s.pl-waw.scw.cloud
nodes.k8s.pl-waw.scw.cloud
kafk.pl-waw.scw.cloud
mgdb.pl-waw.scw.cloud
rdb.pl-waw.scw.cloud
s3.pl-waw.scw.cloud
s3-website.pl-waw.scw.cloud
scbl.pl-waw.scw.cloud
scalebook.scw.cloud
smartlabeling.scw.cloud
dedibox.fr
scw.site
ams.scw.site
waw.scw.site
schokokeks.net
gov.scot
service.gov.scot
mygov.scot
scrysec.com
client.scrypted.io
firewall-gateway.com
firewall-gateway.de
my-gateway.de
my-router.de
spdns.de
spdns.eu
firewall-gateway.net
my-firewall.org
myfirewall.org
spdns.org
seidat.net
sellfy.store
minisite.ms
senseering.net
servebolt.cloud
biz.ua
co.ua
pp.ua
as.sh.cn
vicp.fun
yicp.fun
zicp.fun
sheezy.games
myshopblocks.com
myshopify.com
shopitsite.com
shopware.shop
shopware.store
mo-siemens.io
1kapp.com
appchizi.com
applinzi.com
sinaapp.com
vipsinaapp.com
siteleaf.net
sliplane.app
small-web.org
aeroport.fr
avocat.fr
chambagri.fr
chirurgiens-dentistes.fr
experts-comptables.fr
medecin.fr
notaires.fr
pharmacien.fr
port.fr
veterinaire.fr
vp4.me
*.snowflake.app
*.privatelink.snowflake.app
streamlit.app
streamlitapp.com
try-snowplow.com
mafelo.net
sol.site
playstation-cloud.com
srht.site
apps.lair.io
*.stolos.io
4.at
my.at
my.de
*.nxa.eu
nx.gw
*.apps.grok.bot
*.pages.grok.bot
*.cursorusercontent.com
grok.me
spawnbase.app
customer.speedpartner.de
myspreadshop.at
myspreadshop.com.au
myspreadshop.be
myspreadshop.ca
myspreadshop.ch
myspreadshop.com
myspreadshop.de
myspreadshop.dk
myspreadshop.es
myspreadshop.fi
myspreadshop.fr
myspreadshop.ie
myspreadshop.it
myspreadshop.net
myspreadshop.nl
myspreadshop.no
myspreadshop.pl
myspreadshop.se
myspreadshop.co.uk
w-corp-staticblitz.com
w-credentialless-staticblitz.com
w-staticblitz.com
bolt.host
stackhero-network.com
runs.onstackit.cloud
stackit.gg
stackit.rocks
stackit.run
stackit.zone
sryze.cc
indevs.in
musician.io
novecore.site
statichost.page
feedback.ac
forms.ac
assessments.cx
calculators.cx
funnels.cx
paynow.cx
quizzes.cx
researched.cx
tests.cx
surveys.so
ipfs.storacha.link
ipfs.w3s.link
storebase.store
strapiapp.com
media.strapiapp.com
vps-host.net
atl.jelastic.vps-host.net
njs.jelastic.vps-host.net
ric.jelastic.vps-host.net
streak-link.com
streaklinks.com
streakusercontent.com
soc.srcf.net
user.srcf.net
utwente.io
temp-dns.com
supabase.co
realtime.supabase.co
storage.supabase.co
supabase.in
supabase.net
surge.sh
syncloud.it
dscloud.biz
direct.quickconnect.cn
dsmynas.com
familyds.com
diskstation.me
dscloud.me
i234.me
myds.me
synology.me
dscloud.mobi
dsmynas.net
familyds.net
dsmynas.org
familyds.org
direct.quickconnect.to
vpnplus.to
mytabit.com
mytabit.co.il
tabitorder.co.il
taifun-dns.de
erp.dev
web.erp.dev
ts.net
*.c.ts.net
gda.pl
gdansk.pl
gdynia.pl
med.pl
sopot.pl
taveusercontent.com
p.tawk.email
p.tawkto.email
tche.br
site.tb-hosting.com
directwp.eu
ec.cc
eu.cc
gu.cc
uk.cc
us.cc
edugit.io
s3.teckids.org
telebit.app
telebit.io
*.telebit.xyz
teleport.sh
*.firenet.ch
*.svc.firenet.ch
reservd.com
thingdustdata.com
cust.dev.thingdust.io
reservd.dev.thingdust.io
cust.disrec.thingdust.io
reservd.disrec.thingdust.io
cust.prod.thingdust.io
cust.testing.thingdust.io
reservd.testing.thingdust.io
tickets.io
t3.storage.dev
t3.storageapi.dev
arvo.network
azimuth.network
tlon.network
torproject.net
pages.torproject.net
townnews-staging.com
12hp.at
2ix.at
4lima.at
lima-city.at
12hp.ch
2ix.ch
4lima.ch
lima-city.ch
trafficplex.cloud
de.cool
12hp.de
2ix.de
4lima.de
lima-city.de
1337.pictures
clan.rip
lima-city.rocks
webspace.rocks
lima.zone
*.transurl.be
*.transurl.eu
site.transip.me
*.transurl.nl
*.triton.zone
tunnelmole.net
tuxfamily.org
typedream.app
pro.typeform.com
uber.space
hk.com
inc.hk
ltd.hk
hk.org
it.com
umso.co
unison-services.cloud
virtual-user.de
virtualuser.de
obj.ag
name.pm
sch.tf
biz.wf
sch.wf
org.yt
rs.ba
bielsko.pl
urown.cloud
dnsupdate.info
us.org
v.ua
val.run
web.val.run
vercel.app
v0.build
vercel.dev
vusercontent.net
tmp.now
vercel.run
now.sh
2038.io
vibekit.page
v-info.info
vistablog.ir
deus-canvas.com
vivenushop.com
vivenushop.dev
voorloper.cloud
*.vultrobjects.com
wafflecell.com
wal.app
wasmer.app
webflow.io
webflowtest.io
*.webhare.dev
hotelwithflight.com
reserve-online.net
book.online
cprapid.com
pleskns.com
wp2.host
pdns.page
plesk.page
cpanel.site
wpsquared.site
*.wadl.top
remotewd.com
box.ca
pages.wiardweb.com
toolforge.org
wmcloud.org
beta.wmcloud.org
wmflabs.org
hrsn.dev
is-a.dev
vps.hrsn.net
localcert.net
windsurf.app
windsurf.build
drive-platform.com
drive-platform.io
panel.gg
daemon.panel.gg
base44.app
base44-sandbox.com
wixsite.com
wixstudio.com
editorx.io
wixstudio.io
wix.run
messwithdns.com
woltlab-demo.com
myforum.community
community-pro.de
diskussionsbereich.de
community-pro.net
meinforum.net
affinitylottery.org.uk
raffleentry.org.uk
weeklylottery.org.uk
wpenginepowered.com
js.wpenginepowered.com
*.xenonconnect.de
half.host
cistron.nl
demon.nl
xs4all.space
xtooldevice.com
yandexcloud.net
storage.yandexcloud.net
website.yandexcloud.net
sourcecraft.site
official.academy
yolasite.com
ynh.fr
nohost.me
noho.st
za.net
za.org
zap.cloud
zeabur.app
*.zerops.app
prg1-zerops.zone
*.zerops.zone
bss.design
basicserver.io
virtualserver.io
enterprisecloud.nu
zone.id
nett.to
zabc.net`;
var PUBLIC_SUFFIX_RULES = RULES.split("\n");

// src/internal/conformance/url-hosts.ts
var SHARED_HOSTS = /* @__PURE__ */ new Set([
  "cloudfront.net",
  "amazonaws.com",
  "storage.googleapis.com",
  "blob.core.windows.net",
  "web.core.windows.net",
  "herokuapp.com",
  "vercel.app",
  "netlify.app",
  "pages.dev",
  "workers.dev",
  "github.io",
  "githubusercontent.com",
  "gitlab.io",
  "bitbucket.io",
  "appspot.com",
  "firebaseapp.com",
  "web.app",
  "azurewebsites.net",
  "elasticbeanstalk.com",
  "onrender.com",
  "railway.app",
  "fly.dev",
  "deno.dev",
  "glitch.me",
  "repl.co",
  "surge.sh",
  "ngrok.io",
  "r2.dev",
  "blogspot.com",
  "blogspot.co.uk",
  "blogspot.de",
  "blogspot.in",
  "wordpress.com",
  "wixsite.com",
  "translate.goog",
  "ipfs.io",
  "dweb.link",
  "bit.ly",
  "tinyurl.com"
]);
var TRACKER_HOSTS = /* @__PURE__ */ new Set([
  "doubleclick.net",
  "google-analytics.com",
  "googletagmanager.com",
  "googleadservices.com",
  "googlesyndication.com",
  "2mdn.net",
  "facebook.net",
  "scorecardresearch.com",
  "criteo.com",
  "taboola.com",
  "outbrain.com",
  "adnxs.com",
  "hotjar.com",
  "segment.io",
  "mixpanel.com",
  "amplitude.com",
  "quantserve.com",
  "moatads.com",
  "adsrvr.org",
  "casalemedia.com",
  "rubiconproject.com",
  "pubmatic.com",
  "openx.net",
  "clarity.ms",
  "branch.io",
  "appsflyer.com",
  "adjust.com",
  "kochava.com",
  "smartadserver.com",
  "teads.tv",
  "yieldmo.com",
  "bat.bing.com"
]);
var PSL = new Set(PUBLIC_SUFFIX_RULES);
function publicSuffixOf(host) {
  const labels = host.toLowerCase().split(".");
  for (let index = 0; index < labels.length; index++) {
    const candidate = labels.slice(index).join(".");
    if (PSL.has(`!${candidate}`)) {
      const exception = labels.slice(index + 1).join(".");
      return exception === "" ? null : exception;
    }
  }
  for (let index = 0; index < labels.length; index++) {
    const candidate = labels.slice(index).join(".");
    if (PSL.has(candidate)) return candidate;
    const parent = labels.slice(index + 1).join(".");
    if (parent !== "" && PSL.has(`*.${parent}`)) return candidate;
  }
  return null;
}
function urlHostProblem(host) {
  if (typeof host !== "string" || !/^(?:\*\.)?[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i.test(host)) {
    return "is not a host pattern (a domain such as slack.com, or *.slack.com)";
  }
  const bare = host.toLowerCase().replace(/^\*\./, "");
  if (bare.split(".").some((label) => label.startsWith("xn--"))) return "is a punycode host (a label starting xn--), which hides what it is";
  const suffix = publicSuffixOf(bare);
  if (suffix === null) return "names no public suffix (its top-level domain is not in the Public Suffix List)";
  if (suffix === bare) return `is a public suffix (${bare}), which names no site`;
  for (const listed of SHARED_HOSTS) if (bare === listed || bare.endsWith(`.${listed}`)) return `is a shared host (${listed}), which anyone can claim`;
  for (const listed of TRACKER_HOSTS) if (bare === listed || bare.endsWith(`.${listed}`)) return `is a tracker (${listed}), which is no source's destination`;
  return null;
}
function thumbnailHostProblem(url) {
  let host;
  try {
    host = new URL(url).hostname;
  } catch {
    return "is not a URL";
  }
  return urlHostProblem(host);
}

// src/internal/conformance/declaration.ts
var PREFIXES = [
  { pattern: /^(?:delete|remove|purge|trash)_/, class: "delete", because: "a method that deletes something is class delete" },
  { pattern: /^(?:send|post|reply|forward|publish)_/, class: "send", because: "a method that sends something is class send" },
  { pattern: /^share_/, class: "share", because: "a method that widens access is class share" },
  { pattern: /^(?:export|download)_/, class: "export", because: "a method whose output leaves the provider is class export" },
  { pattern: /^(?:create|update|write|set|edit|put|patch|insert|add|modify|move|rename|upload|save)_/, class: "write", because: "a method that changes something is class write" },
  { pattern: /^admin_/, class: "admin", because: "a method that administers the provider is class admin" }
];
var RISK = { read: 0, write: 1, export: 2, send: 3, share: 4, delete: 5, admin: 6 };
function sameRule(row, wildcard) {
  const operations = new Set(wildcard.operations ?? []);
  const same = (row.operations ?? []).length === operations.size && (row.operations ?? []).every((operation) => operations.has(operation));
  return row.class === wildcard.class && row.effect === wildcard.effect && same;
}
function methodName(method) {
  return method.startsWith("mcp:") ? method.slice("mcp:".length) : method;
}
function declarationFindings(installed) {
  const findings = [];
  const { manifest } = installed;
  const name = manifest.plugin.name;
  const expectedPackage = `@we-the-rebel-alliance/${name}-plugin`;
  if (installed.package !== expectedPackage) {
    findings.push(
      error("names.package", `the package is ${installed.package}, and contract \xA73 derives ${expectedPackage} from the plugin name ${name}`, {
        path: "package.json",
        fix: `Rename the package to ${expectedPackage}, or change capabilities.plugin.name to the name the package already uses.`
      })
    );
  }
  for (const [method, item] of Object.entries(manifest.methods)) {
    const named = methodName(method);
    if (named === "*") continue;
    for (const prefix of PREFIXES) {
      if (!prefix.pattern.test(named) || item.class === prefix.class) continue;
      if (RISK[item.class] > RISK[prefix.class]) continue;
      findings.push(
        error("methods.class", `${method} is class ${item.class}, and its name says ${prefix.class}: ${prefix.because}`, {
          path: `capabilities.methods.${method}.class`,
          fix: `Set its class to ${prefix.class}, or rename it so the name and the class agree.`
        })
      );
      break;
    }
    if (METHOD_CLASSES.includes(item.class) === false) {
      findings.push(error("methods.class", `${method} names no class the contract defines`, { path: `capabilities.methods.${method}.class` }));
    }
    if (methodRequiresAsk(manifest, method, item) && item.effect !== "ask") {
      findings.push(
        warning("methods.effect-ask", `${method} is class ${item.class}${item.effect === "deny" ? "" : " and does not declare effect: ask"}: the generated access rule asks by default, and effect: ask keeps an allow rule from skipping the confirmation`, {
          path: `capabilities.methods.${method}.effect`,
          fix: `Declare effect: "ask" (or "deny") on ${method} so Decision 0088 item 6 confirmation asks on every route.`
        })
      );
    }
    if (item.plans === true && item.class !== "read") {
      findings.push(
        error("methods.plans", `${method} plans a change and is class ${item.class}: a plan writes nothing, so its method is a read`, {
          path: `capabilities.methods.${method}.class`,
          fix: "Make the planning method class read, and leave the change to the method its commits names."
        })
      );
    }
    if (item.commits !== void 0 && manifest.methods[item.commits]?.class !== "read") {
      findings.push(
        error("methods.commits", `${method} commits ${item.commits}, which is class ${manifest.methods[item.commits]?.class}: a plan dry-runs the change and is a read`, {
          path: `capabilities.methods.${method}.commits`,
          fix: `Class ${item.commits} read, or name another planning method.`
        })
      );
    }
    const wildcard = manifest.methods["mcp:*"];
    if (method.startsWith("mcp:") && method !== "mcp:*" && wildcard !== void 0 && sameRule(item, wildcard)) {
      findings.push(
        warning("methods.mcp-wildcard", `${method} is listed beside mcp:*, and classifies the tool as the wildcard does`, {
          path: `capabilities.methods.${method}`,
          fix: "Remove the row, or give the tool its own class, effect or operations where it differs from mcp:*."
        })
      );
    }
  }
  for (const source of manifest.sources) {
    const method = manifest.methods[source.method];
    if (method === void 0) continue;
    if (method.class !== "read") {
      findings.push(
        error("sources.method", `${source.id} is read by ${source.method}, which is class ${method.class}: a source is a read`, {
          path: `capabilities.sources.${source.id}.method`,
          fix: `Read ${source.id} through a read method.`
        })
      );
    }
    if (source.operations !== void 0 && method.operations !== void 0) {
      for (const operation of source.operations) {
        if (method.operations.includes(operation)) continue;
        findings.push(
          error("sources.operations", `${source.id} asserts ${operation}, and ${source.method} does not list it among its operations`, {
            path: `capabilities.sources.${source.id}.operations`,
            fix: `Add ${operation} to capabilities.methods.${source.method}.operations, or remove it from the source.`
          })
        );
      }
    }
    if (source.details !== void 0) {
      for (const detail of source.details) {
        if (!detail.id.startsWith(`${source.id}.`)) {
          findings.push(
            error("sources.details", `${detail.id} is a detail of ${source.id} and does not begin with ${source.id}.`, {
              path: `capabilities.sources.${source.id}.details`,
              fix: `Rename the detail to ${source.id}.<name>.`
            })
          );
        }
        const read = manifest.methods[detail.method];
        if (read !== void 0 && read.class !== "read") {
          findings.push(
            error("sources.details", `${detail.id} is read by ${detail.method}, which is class ${read.class}: a detail read is a read`, {
              path: `capabilities.sources.${source.id}.details`
            })
          );
        }
      }
    }
    const suggested = source.scope?.suggest;
    if (suggested !== void 0) {
      const read = manifest.methods[suggested.method];
      if (read !== void 0 && read.class !== "read") {
        findings.push(
          error("sources.suggest", `${source.id}'s scope is listed by ${suggested.method}, which is class ${read.class}: a bind-time read is a read`, {
            path: `capabilities.sources.${source.id}.scope.suggest.method`
          })
        );
      }
      for (const operation of suggested.operations ?? []) {
        if ((source.operations ?? []).includes(operation)) {
          findings.push(
            error("sources.suggest", `${source.id}'s suggest lists ${operation}, which the source's own operations also list: a bind-time read stays out of the running grant`, {
              path: `capabilities.sources.${source.id}.scope.suggest.operations`
            })
          );
        }
      }
    }
    if (source.kind === "snapshot" && source.params !== void 0) {
      for (const [param, spec] of Object.entries(source.params)) {
        if (param === "account" || param === "scope" || Object.hasOwn(source.input ?? {}, param)) {
          findings.push(
            error("sources.params", `${source.id} declares the param ${param}, which a read already supplies: a param cannot replace the source's fixed input, its account or its scope`, {
              path: `capabilities.sources.${source.id}.params.${param}`,
              fix: `Rename the param, or move its fixed value into the source's input.`
            })
          );
        }
        for (const problem of paramSchemaProblems(spec, `param ${param}`)) {
          findings.push(
            error("sources.params", `${source.id}'s ${problem}`, {
              path: `capabilities.sources.${source.id}.params.${param}`,
              fix: "Write the param as JSON Schema 2020-12."
            })
          );
        }
      }
    }
    if (source.kind === "events" && source.thumbnails === true && source.urlHosts === void 0) {
      findings.push(error("sources.thumbnails", `${source.id} declares thumbnails and no urlHosts: a thumbnail is displayed only on a host the source names`, { path: `capabilities.sources.${source.id}.thumbnails` }));
    }
    for (const host of source.urlHosts ?? []) {
      const problem = urlHostProblem(host);
      if (problem !== null) findings.push(error("sources.urlHosts", `${source.id}'s urlHost ${JSON.stringify(host)} ${problem}`, { path: `capabilities.sources.${source.id}.urlHosts` }));
    }
    if (source.kind === "events" && source.urlSchemes !== void 0) {
      const fix = "Declare only the lowercase scheme name, such as tg; https is always allowed.";
      const schemes = source.urlSchemes;
      if (!Array.isArray(schemes)) {
        findings.push(
          error("sources.urlSchemes", `${source.id}'s urlSchemes must be a list of scheme names`, {
            path: `capabilities.sources.${source.id}.urlSchemes`,
            fix
          })
        );
      } else {
        for (const scheme of schemes) {
          const problem = urlSchemeProblem(scheme);
          if (problem !== null) {
            findings.push(
              error("sources.urlSchemes", `${source.id}'s urlScheme ${JSON.stringify(scheme)} ${problem}`, {
                path: `capabilities.sources.${source.id}.urlSchemes`,
                fix
              })
            );
          }
        }
        if (new Set(schemes).size !== schemes.length) {
          findings.push(
            error("sources.urlSchemes", `${source.id}'s urlSchemes repeats a scheme`, {
              path: `capabilities.sources.${source.id}.urlSchemes`,
              fix
            })
          );
        }
        if (schemes.length > URL_SCHEMES_MAX) {
          findings.push(
            error("sources.urlSchemes", `${source.id} declares ${schemes.length} urlSchemes, over the limit of ${URL_SCHEMES_MAX}`, {
              path: `capabilities.sources.${source.id}.urlSchemes`,
              fix
            })
          );
        }
      }
    }
    if (!SOURCE_CATEGORIES.includes(source.category)) {
      findings.push(error("sources.category", `${source.id} requires a declared category`, {
        path: `capabilities.sources.${source.id}.category`,
        fix: `Set category to one of ${SOURCE_CATEGORIES.join(", ")}.`
      }));
    }
  }
  for (const action of manifest.actions) previewFindings(manifest, action, findings);
  return findings;
}
function previewFindings(manifest, action, findings) {
  const preview = manifest.methods[action.preview];
  const commit = manifest.methods[action.commit];
  if (preview !== void 0 && preview.class !== "read") {
    findings.push(
      error("actions.preview", `${action.id}'s preview is ${action.preview}, which is class ${preview.class}: a preview writes nothing`, {
        path: `capabilities.actions.${action.id}.preview`,
        fix: `Preview ${action.id} through a read method, and commit it through ${action.commit}.`
      })
    );
  }
  if (commit !== void 0 && commit.class === "read") {
    findings.push(
      error("actions.commit", `${action.id}'s commit is ${action.commit}, which is class read: committing an action changes something`, {
        path: `capabilities.actions.${action.id}.commit`,
        fix: `Class ${action.commit} by what it does.`
      })
    );
  }
  if (action.preview === action.commit) {
    findings.push(error("actions.commit", `${action.id} previews and commits through ${action.commit}: \xA78 asks for two different methods`, { path: `capabilities.actions.${action.id}` }));
  }
}
function optionsFindings(manifest) {
  const findings = [];
  const schema = manifest.options;
  const properties = schema["properties"] ?? {};
  const access = properties["access"];
  if (access === void 0) {
    findings.push(error("options.access", "the options schema does not declare access", { path: "capabilities.options.properties.access", fix: "Declare access as all, ask-changes or read-only, default all." }));
  } else {
    const values = access["enum"];
    if (Array.isArray(values) && (values.length !== 3 || !["all", "ask-changes", "read-only"].every((value) => values.includes(value)))) {
      findings.push(error("options.access", `access offers ${values.map(String).join(", ")}, and the contract's levels are all, ask-changes and read-only`, { path: "capabilities.options.properties.access.enum" }));
    }
    if (access["default"] !== void 0 && access["default"] !== "all") {
      findings.push(error("options.access-default", `access defaults to ${JSON.stringify(access["default"])}, and standard \xA75 gives all`, { path: "capabilities.options.properties.access.default", fix: "Default access to all." }));
    }
  }
  const untested = properties["allowUntestedHost"];
  if (untested !== void 0 && untested["default"] !== void 0 && untested["default"] !== false) {
    findings.push(error("options.untested-default", `allowUntestedHost defaults to ${JSON.stringify(untested["default"])}, and standard \xA75 gives false`, { path: "capabilities.options.properties.allowUntestedHost.default" }));
  }
  if (manifest.accounts !== void 0 && properties["accounts"] === void 0) {
    findings.push(error("options.accounts", `${manifest.plugin.name} signs in and its options declare no accounts map`, { path: "capabilities.options.properties.accounts", fix: "Declare accounts as a map of alias to profile." }));
  }
  findings.push(...defaultsFindings(schema, properties));
  return findings;
}
function defaultsFindings(schema, properties) {
  const defaults = {};
  for (const [name, value] of Object.entries(properties)) {
    if (value === null || typeof value !== "object") continue;
    const property = value;
    if (property["default"] !== void 0) defaults[name] = property["default"];
  }
  try {
    const parsed = fromJSONSchema(schema).safeParse(defaults);
    if (parsed.success) return [];
    return [
      error("options.defaults", `the options' defaults do not satisfy the options schema: ${parsed.error.issues.map((issue) => `${issue.path.join(".") || "the options"}: ${issue.message}`).join("; ")}`, {
        path: "capabilities.options",
        fix: "Give every option a default the schema accepts."
      })
    ];
  } catch (cause) {
    return [error("options.defaults", `the options schema cannot be read: ${cause instanceof Error ? cause.message : String(cause)}`, { path: "capabilities.options" })];
  }
}

// src/internal/conformance/fixture.ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
function readFixture(directory) {
  let text;
  try {
    text = readFileSync(join(directory, "fixtures", "conformance.json"), "utf8");
  } catch {
    return {};
  }
  try {
    const value = JSON.parse(text);
    if (value === null || typeof value !== "object" || Array.isArray(value)) return { problem: "fixtures/conformance.json is not an object" };
    return { fixture: value };
  } catch (cause) {
    return { problem: `fixtures/conformance.json is not JSON: ${cause instanceof Error ? cause.message : String(cause)}` };
  }
}

// src/internal/conformance/grants.ts
var REQUIRED_GRANT_CODES = ["GRANT_AUDIENCE_MISMATCH", "GRANT_DIGEST_MISMATCH", "GRANT_EXPIRED", "GRANT_REPLAYED"];
function kidOf(token) {
  const [encoded] = token.split(".");
  if (encoded === void 0) return void 0;
  try {
    const header = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
    return typeof header.kid === "string" ? header.kid : void 0;
  } catch {
    return void 0;
  }
}
async function grantFindings(manifest, recorded, options = {}) {
  const findings = [];
  const nonLocal = manifest.actions.filter((action) => !action.effects.includes("local"));
  if (nonLocal.length === 0) return findings;
  if (recorded === void 0 || (recorded.cases ?? []).length === 0) {
    findings.push(
      options.record === true ? warning("grants.recorded", `${manifest.plugin.name} has non-local actions and records no grant case yet`, { path: "fixtures/conformance.json" }) : error("grants.recorded", `${manifest.plugin.name} has non-local actions and records no grant case`, {
        path: "fixtures/conformance.json",
        fix: "Record a valid grant and the four refusals #40 names, then verify them with the grant module."
      })
    );
    return findings;
  }
  const publicKey = recorded.publicKey;
  if (typeof publicKey !== "string" || publicKey.trim() === "") {
    findings.push(error("grants.key", "the grant recording names no host public key", { path: "fixtures/conformance.json", fix: "Record the host's public key, never its private key." }));
    return findings;
  }
  const codes = /* @__PURE__ */ new Set();
  let succeeded = false;
  for (const [index, item] of (recorded.cases ?? []).entries()) {
    const where = `grant(${item.name ?? `case ${index + 1}`})`;
    if (typeof item.token !== "string") {
      findings.push(error("grants.case", `${where} has no token`, { path: "fixtures/conformance.json" }));
      continue;
    }
    if (item.request === void 0) {
      findings.push(error("grants.case", `${where} has no request: the action, consumer, account, scope and manifest it was signed for`, { path: "fixtures/conformance.json" }));
      continue;
    }
    if (item.expect === void 0 || typeof item.expect.ok !== "boolean") {
      findings.push(error("grants.case", `${where} says neither that the grant verifies nor that it is refused`, { path: "fixtures/conformance.json" }));
      continue;
    }
    const act = item.request["act"];
    if (typeof act === "string" && !manifest.actions.some((action) => action.id === act)) {
      findings.push(error("grants.action", `${where} is signed for ${act}, which capabilities.actions does not declare`, { path: "fixtures/conformance.json" }));
    }
    const kid = kidOf(item.token) ?? "host";
    const used = new Set(item.store?.used ?? []);
    const request = {
      ...item.request,
      grant: item.token,
      input: item.input,
      keys: { keys: { [kid]: publicKey } },
      store: {
        consume: async (claims) => {
          if (used.has(claims.jti)) return false;
          used.add(claims.jti);
          return true;
        }
      }
    };
    const outcome = await verifyGrant(request);
    if (item.expect.ok === true) {
      if (!outcome.ok) {
        findings.push(error("grants.verdict", `${where} does not verify: ${outcome.code} (${outcome.reason})`, { path: "fixtures/conformance.json" }));
        continue;
      }
      succeeded = true;
      continue;
    }
    const expected = typeof item.expect.code === "string" ? item.expect.code : void 0;
    if (outcome.ok) {
      findings.push(error("grants.verdict", `${where} verifies, and the recording says it is refused${expected === void 0 ? "" : ` (${expected})`}`, { path: "fixtures/conformance.json" }));
      continue;
    }
    codes.add(outcome.code);
    if (expected !== void 0 && outcome.code !== expected) findings.push(error("grants.verdict", `${where} is refused with ${outcome.code}, not the recorded ${expected}`, { path: "fixtures/conformance.json" }));
  }
  if (!succeeded) findings.push(error("grants.cases", "no recorded grant verifies: a verifier that only refuses is not proven", { path: "fixtures/conformance.json" }));
  const missing = REQUIRED_GRANT_CODES.filter((code) => !codes.has(code));
  if (missing.length > 0) {
    findings.push(
      error("grants.cases", `the recording proves no ${missing.join(", ")}: #40's negative cases settle where the per-plugin copies disagreed`, {
        path: "fixtures/conformance.json",
        fix: "Record one case for each required refusal."
      })
    );
  }
  return findings;
}
function rpcConfirmationFindings(manifest, recorded, options = {}) {
  const calls = recorded?.calls ?? [];
  if (calls.length === 0) return [];
  const findings = [];
  for (const [index, call] of calls.entries()) {
    const method = typeof call.method === "string" ? call.method : "";
    const item = manifest.methods[method];
    if (item === void 0) {
      findings.push(error("rpc.method", `rpc.calls[${index}] names ${String(call.method)}, which is not a declared method`, { path: "fixtures/conformance.json" }));
      continue;
    }
    if (item.class === "read" && item.commits === void 0 && item.effect !== "ask" && item.effect !== "deny") continue;
    const expect = call.expect !== null && typeof call.expect === "object" ? call.expect : {};
    if (call.ask === "denied") {
      const refused = expect["code"] === "PERMISSION_DENIED";
      if (!refused) findings.push(error("rpc.confirmation", `${method} is class ${item.class}, and its recorded RPC call with the ask denied answers ${String(expect["code"])}, not PERMISSION_DENIED`, { path: "fixtures/conformance.json", fix: "Refuse a non-read method over RPC without an answered ask or a valid grant." }));
      continue;
    }
    if (call.grant !== void 0 && call.ask === "none" && expect["ok"] !== true) {
      findings.push(error("rpc.grant", `${method}'s RPC call presents a grant and answers ${String(expect["code"] ?? expect["ok"])}, not success`, { path: "fixtures/conformance.json" }));
    }
  }
  return findings;
}

// src/internal/host/index.ts
import { fork } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join as join2, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

// src/internal/synthetic.ts
var plain2 = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
var trusted = /* @__PURE__ */ new WeakMap();
function invalid(what) {
  throw new Error(`SYNTHETIC_FIXTURE_INVALID: ${what}. Next step: fix the syntheticProviderFixture(...) call.`);
}
function cloneJson(value, what) {
  try {
    const text = JSON.stringify(value);
    if (text === void 0) invalid(`${what} is not JSON`);
    return JSON.parse(text);
  } catch (error2) {
    if (error2 instanceof Error && error2.message.startsWith("SYNTHETIC_FIXTURE_INVALID:")) throw error2;
    invalid(`${what} must be JSON-serializable`);
  }
}
function checkSyntheticCredential(value, where) {
  if (value === void 0) return void 0;
  if (typeof value !== "string" || !value.startsWith("synthetic-") || value.length <= "synthetic-".length) {
    invalid(`${where} must be a clearly synthetic credential starting with "synthetic-"`);
  }
  if (secretKinds(value).length > 0) invalid(`${where} looks like a real credential; use a synthetic-\u2026 value`);
  if (/\s/.test(value)) invalid(`${where} must not contain whitespace`);
  return value;
}
function checkNoRealCredentials(value, where) {
  if (Array.isArray(value)) {
    value.forEach((item, index) => checkNoRealCredentials(item, `${where}[${index}]`));
    return;
  }
  if (!plain2(value)) return;
  for (const [key, item] of Object.entries(value)) {
    if (typeof item === "string" && item !== "" && secretKinds(item).length > 0) {
      invalid(`${where}.${key} looks like a real credential; use a synthetic-\u2026 value`);
    }
    if (/(?:token|secret|password|passwd|pwd|api[_-]?key|authorization|cookie|credential)$/i.test(key)) {
      if (typeof item === "string" && item !== "" && !item.startsWith("synthetic-")) {
        invalid(`${where}.${key} must be a synthetic-\u2026 value, never a real credential`);
      }
    }
    if (key === "credential" && plain2(item)) {
      for (const field of ["value", "key", "access", "secret", "token"]) {
        const held = item[field];
        if (typeof held === "string" && held !== "" && !held.startsWith("synthetic-")) {
          invalid(`${where}.${key}.${field} must be a synthetic-\u2026 value, never a real credential`);
        }
      }
    }
    if (typeof item === "object" && item !== null) checkNoRealCredentials(item, `${where}.${key}`);
  }
}
function deepFreeze(value, seen = /* @__PURE__ */ new WeakSet()) {
  if (typeof value !== "object" || value === null) return value;
  if (seen.has(value)) return value;
  seen.add(value);
  for (const child of Object.values(value)) deepFreeze(child, seen);
  return Object.freeze(value);
}
function valueNamesTarget(value, target) {
  if (typeof value === "string") return value === target;
  if (Array.isArray(value)) return value.some((item) => valueNamesTarget(item, target));
  if (plain2(value)) return Object.entries(value).some(([key, item]) => key === target || valueNamesTarget(item, target));
  return false;
}
function expectedTransitionOf(value, where, target) {
  if (!plain2(value)) invalid(`${where}.state must be an object with path, optional identity, before and after`);
  if (!Array.isArray(value.path)) invalid(`${where}.state.path must be an array of state keys`);
  const path = [];
  for (const [index, segment] of value.path.entries()) {
    if (typeof segment !== "string" || segment.trim() === "") invalid(`${where}.state.path[${index}] must be a non-empty key`);
    path.push(segment);
  }
  let identity;
  if (value.identity !== void 0) {
    if (!plain2(value.identity) || Object.keys(value.identity).length === 0) {
      invalid(`${where}.state.identity must be a non-empty identity object`);
    }
    for (const [key, item] of Object.entries(value.identity)) {
      if (key.trim() === "" || item === void 0) invalid(`${where}.state.identity.${key || "(empty)"} must be a JSON identity field`);
    }
    identity = cloneJson(value.identity, `${where}.state.identity`);
    checkNoRealCredentials(identity, `${where}.state.identity`);
  }
  const hasBefore = Object.prototype.hasOwnProperty.call(value, "before");
  const hasAfter = Object.prototype.hasOwnProperty.call(value, "after");
  if (hasBefore && value.before === void 0) invalid(`${where}.state.before must be a JSON value; omit it when the entity is absent`);
  if (hasAfter && value.after === void 0) invalid(`${where}.state.after must be a JSON value; omit it when the entity is absent`);
  if (!hasBefore && !hasAfter) invalid(`${where}.state must declare at least one of before or after`);
  const before = hasBefore ? cloneJson(value.before, `${where}.state.before`) : void 0;
  const after = hasAfter ? cloneJson(value.after, `${where}.state.after`) : void 0;
  if (hasBefore) checkNoRealCredentials(before, `${where}.state.before`);
  if (hasAfter) checkNoRealCredentials(after, `${where}.state.after`);
  if (hasBefore && hasAfter && canonicalJson(before) === canonicalJson(after)) {
    invalid(`${where}.state before and after must describe a real transition, not the same value`);
  }
  const targetBearing = path.includes(target) || identity !== void 0 && valueNamesTarget(identity, target) || hasBefore && valueNamesTarget(before, target) || hasAfter && valueNamesTarget(after, target);
  if (!targetBearing) invalid(`${where}.state must name the expected target ${JSON.stringify(target)} in its path, identity, before or after`);
  return {
    path,
    ...identity === void 0 ? {} : { identity },
    ...hasBefore ? { before } : {},
    ...hasAfter ? { after } : {}
  };
}
function expectedEffectOf(value, where, accounts) {
  if (!plain2(value)) invalid(`${where} must be an object with operation, account, target and state`);
  if (typeof value.operation !== "string" || value.operation.trim() === "") invalid(`${where}.operation must be a non-empty operation`);
  if (typeof value.target !== "string" || value.target.trim() === "") invalid(`${where}.target must be a non-empty target`);
  if (typeof value.account !== "string" || value.account.trim() === "") invalid(`${where}.account must be a non-empty account alias`);
  if (!isAlias(value.account)) invalid(`${where}.account must be a valid lowercase alias`);
  if (accounts.length > 0 && !accounts.some((account) => account.alias === value.account)) {
    invalid(`${where}.account ${JSON.stringify(value.account)} is not one of the fixture accounts ${accounts.map((account) => account.alias).join(", ")}`);
  }
  if (secretKinds(value.operation).length > 0 || secretKinds(value.target).length > 0) invalid(`${where} looks like a real credential`);
  if (value.state === void 0) invalid(`${where}.state must declare the independent expected before/after state transition`);
  const state = expectedTransitionOf(value.state, where, value.target);
  return { operation: value.operation, account: value.account, target: value.target, state };
}
function syntheticProviderFixture(spec) {
  if (!plain2(spec)) invalid("the fixture spec must be an object");
  if (typeof spec.plugin !== "string" || spec.plugin.trim() === "") invalid("plugin must name the plugin's manifest name");
  const accountsInput = spec.accounts ?? [];
  if (!Array.isArray(accountsInput)) invalid("accounts must be an array");
  const aliases = /* @__PURE__ */ new Set();
  const accounts = [];
  for (const [index, account] of accountsInput.entries()) {
    if (!plain2(account)) invalid(`accounts[${index}] must be an object`);
    if (typeof account.alias !== "string" || !isAlias(account.alias)) invalid(`accounts[${index}].alias must be a valid lowercase alias`);
    if (aliases.has(account.alias)) invalid(`accounts repeats alias ${account.alias}`);
    aliases.add(account.alias);
    if (account.profile !== void 0 && !plain2(account.profile)) invalid(`accounts[${index}].profile must be an object`);
    const profile = account.profile === void 0 ? void 0 : cloneJson(account.profile, `accounts[${index}].profile`);
    if (profile !== void 0) checkNoRealCredentials(profile, `accounts[${index}].profile`);
    const credential = checkSyntheticCredential(account.credential, `accounts[${index}].credential`);
    accounts.push({
      alias: account.alias,
      ...profile === void 0 ? {} : { profile },
      ...credential === void 0 ? {} : { credential }
    });
  }
  const rawState = spec.state ?? {};
  if (!plain2(rawState)) invalid("state must be an object");
  const state = cloneJson(rawState, "state");
  checkNoRealCredentials(state, "state");
  const rawInputs = spec.inputs ?? {};
  if (!plain2(rawInputs)) invalid("inputs must be a map of method name to input object");
  const inputs = {};
  for (const [method, input] of Object.entries(rawInputs)) {
    if (!plain2(input)) invalid(`inputs.${method} must be an object`);
    const cloned = cloneJson(input, `inputs.${method}`);
    checkNoRealCredentials(cloned, `inputs.${method}`);
    inputs[method] = cloned;
  }
  let expectedEffects = {};
  if (spec.expectedEffects !== void 0) {
    if (!plain2(spec.expectedEffects)) invalid("expectedEffects must be a map of method name to expected operation/account/target");
    for (const [method, expected] of Object.entries(spec.expectedEffects)) {
      if (method.trim() === "") invalid("expectedEffects keys must be method names");
      expectedEffects[method] = expectedEffectOf(expected, `expectedEffects.${method}`, accounts);
    }
  }
  expectedEffects = cloneJson(expectedEffects, "expectedEffects");
  if (spec.fetch !== void 0 && typeof spec.fetch !== "function") invalid("fetch must be a function");
  let mcp;
  if (spec.mcp !== void 0) {
    if (!plain2(spec.mcp)) invalid("mcp must be an object");
    if (!Array.isArray(spec.mcp.tools)) invalid("mcp.tools must be an array");
    const names = /* @__PURE__ */ new Set();
    const tools = [];
    for (const [index, tool] of spec.mcp.tools.entries()) {
      if (!plain2(tool)) invalid(`mcp.tools[${index}] must be an object`);
      if (typeof tool.name !== "string" || tool.name.trim() === "") invalid(`mcp.tools[${index}].name must be a non-empty string`);
      if (names.has(tool.name)) invalid(`mcp.tools repeats ${tool.name}`);
      names.add(tool.name);
      if (tool.mutating !== void 0 && typeof tool.mutating !== "boolean") invalid(`mcp.tools[${index}].mutating must be a boolean`);
      if (tool.arguments !== void 0 && !plain2(tool.arguments)) invalid(`mcp.tools[${index}].arguments must be an object`);
      const args = tool.arguments === void 0 ? void 0 : cloneJson(tool.arguments, `mcp.tools[${index}].arguments`);
      if (args !== void 0) checkNoRealCredentials(args, `mcp.tools[${index}].arguments`);
      tools.push({
        name: tool.name,
        ...tool.mutating === void 0 ? {} : { mutating: tool.mutating },
        ...args === void 0 ? {} : { arguments: args }
      });
    }
    if (spec.mcp.call !== void 0 && typeof spec.mcp.call !== "function") invalid("mcp.call must be a function");
    const call = spec.mcp.call;
    mcp = { tools, ...call === void 0 ? {} : { call } };
  }
  if (spec.answerAsk !== void 0 && typeof spec.answerAsk !== "function") invalid("answerAsk must be a function");
  let uncertain;
  if (spec.uncertain !== void 0) {
    if (!plain2(spec.uncertain) || typeof spec.uncertain.method !== "string" || spec.uncertain.method.trim() === "") {
      invalid("uncertain.method must name a mutation method");
    }
    uncertain = Object.freeze({ method: spec.uncertain.method });
  }
  const canonical = {
    plugin: spec.plugin,
    accounts,
    state,
    inputs,
    expectedEffects,
    ...spec.fetch === void 0 ? {} : { fetch: spec.fetch },
    ...mcp === void 0 ? {} : { mcp },
    ...spec.answerAsk === void 0 ? {} : { answerAsk: spec.answerAsk },
    ...uncertain === void 0 ? {} : { uncertain }
  };
  const fixture = Object.freeze({
    kind: "synthetic-provider-fixture",
    plugin: spec.plugin,
    accounts: deepFreeze(accounts),
    state: deepFreeze(cloneJson(state, "state")),
    inputs: deepFreeze(cloneJson(inputs, "inputs")),
    expectedEffects: deepFreeze(cloneJson(expectedEffects, "expectedEffects")),
    ...uncertain === void 0 ? {} : { uncertain }
  });
  trusted.set(fixture, canonical);
  return fixture;
}
function isTrustedSyntheticFixture(value) {
  return typeof value === "object" && value !== null && trusted.has(value);
}
function syntheticFixtureSpec(value) {
  return isTrustedSyntheticFixture(value) ? trusted.get(value) : void 0;
}
function serializeSyntheticFixture(fixture) {
  const spec = trusted.get(fixture);
  if (spec === void 0) throw new Error("SYNTHETIC_FIXTURE_UNTRUSTED: the synthetic provider fixture was not created by syntheticProviderFixture. Next step: use the factory export.");
  const serialized = {
    plugin: spec.plugin,
    accounts: cloneJson(spec.accounts ?? [], "accounts"),
    state: cloneJson(spec.state ?? {}, "state"),
    inputs: cloneJson(spec.inputs ?? {}, "inputs"),
    expectedEffects: cloneJson(spec.expectedEffects ?? {}, "expectedEffects"),
    ...spec.uncertain === void 0 ? {} : { uncertain: spec.uncertain },
    mcpTools: cloneJson(spec.mcp?.tools ?? [], "mcp.tools"),
    hasFetch: spec.fetch !== void 0,
    hasAnswerAsk: spec.answerAsk !== void 0,
    hasMcp: spec.mcp !== void 0,
    hasMcpCall: spec.mcp?.call !== void 0
  };
  const adapters = {
    ...spec.fetch === void 0 ? {} : { fetch: spec.fetch },
    ...spec.answerAsk === void 0 ? {} : { answerAsk: spec.answerAsk },
    ...spec.mcp?.call === void 0 ? {} : { mcpCall: spec.mcp.call }
  };
  return { serialized, adapters };
}
var SyntheticUncertainError = class extends Error {
  constructor(message = "UNAVAILABLE: the synthetic provider connection failed after the effect was applied. Next step: check provider state before retrying; the kit does not retry.") {
    super(message);
    this.name = "SyntheticUncertainError";
  }
};
function normalizeSyntheticEffect(input, context) {
  const where = context.where ?? "recordEffect";
  if (!plain2(input)) throw new Error(`SYNTHETIC_FIXTURE_INVALID: ${where} needs { operation, target, account? }. Next step: call context.recordEffect with an exact operation, account and target.`);
  const operation = input["operation"];
  const target = input["target"];
  const rawAccount = input["account"];
  const detail = input["detail"];
  if (typeof operation !== "string" || operation.trim() === "") throw new Error(`SYNTHETIC_FIXTURE_INVALID: ${where}.operation must be a non-empty string`);
  if (typeof target !== "string" || target.trim() === "") throw new Error(`SYNTHETIC_FIXTURE_INVALID: ${where}.target must be a non-empty string`);
  if (detail !== void 0 && !plain2(detail)) throw new Error(`SYNTHETIC_FIXTURE_INVALID: ${where}.detail must be an object`);
  const aliases = context.accounts.map((account2) => account2.alias);
  let account;
  if (rawAccount !== void 0 && typeof rawAccount !== "string") throw new Error(`SYNTHETIC_FIXTURE_INVALID: ${where}.account must be an account alias`);
  if (typeof rawAccount === "string" && rawAccount !== "") account = rawAccount;
  if (account !== void 0 && context.account !== void 0 && account !== context.account) {
    throw new Error(`SYNTHETIC_FIXTURE_INVALID: ${where}.account ${JSON.stringify(account)} does not match the active account ${JSON.stringify(context.account)}`);
  }
  if (account === void 0) account = context.account;
  if (account === void 0) {
    if (aliases.length > 0) throw new Error(`SYNTHETIC_FIXTURE_INVALID: ${where}.account is required for a fixture with accounts (${aliases.join(", ")})`);
    account = "default";
  }
  if (aliases.length > 0 && !aliases.includes(account)) throw new Error(`SYNTHETIC_FIXTURE_INVALID: ${where}.account ${JSON.stringify(account)} is not one of ${aliases.join(", ")}`);
  if (!isAlias(account)) throw new Error(`SYNTHETIC_FIXTURE_INVALID: ${where}.account must be a valid lowercase alias`);
  if (detail !== void 0) checkNoRealCredentials(detail, `${where}.detail`);
  return {
    operation,
    account,
    target,
    ...context.method === void 0 ? {} : { method: context.method },
    detail: detail === void 0 ? {} : cloneJson(detail, `${where}.detail`)
  };
}

// src/internal/host/errors.ts
var HostError = class extends Error {
  code;
  next;
  constructor(code, message, next) {
    super(`${code}: ${message.replace(/[.!?]$/, "")}. Next step: ${next}`);
    this.name = "HostError";
    this.code = code;
    this.next = next;
  }
};

// src/internal/host/activation.ts
var sleepFor = (ms) => new Promise((resolve5) => setTimeout(resolve5, ms));
async function waitForActivation(options) {
  const timeoutMs = options.timeoutMs ?? 1e4;
  const pollMs = options.pollMs ?? 25;
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? sleepFor;
  const started = now();
  for (; ; ) {
    if (await options.isActive()) return;
    const elapsed = now() - started;
    if (elapsed >= timeoutMs) {
      throw new HostError("HOST_TIMEOUT", `the plugin did not become active within ${timeoutMs} ms`, "read the host log for a setup error; T1 cannot call a plugin before it finishes setup");
    }
    await sleep(Math.min(pollMs, Math.max(1, timeoutMs - elapsed)));
  }
}

// src/internal/host/codemode.ts
var PSYCHOSCRIPT_PIN = Object.freeze({
  npm: "0.20.0",
  rust: "0.9.0",
  opencode: "2.6.7"
});
var PSYCHOSCRIPT_CONFINEMENT = Object.freeze({
  blockedGlobals: Object.freeze("fetch fs process Bun require import eval Function globalThis".split(" ")),
  hostFunctionsOnly: true
});
function createCodeMode(session, options = {}) {
  let counter = 0;
  const used = /* @__PURE__ */ new Set();
  const nextID = options.nextID ?? (() => `${session.sessionID}:call:${++counter}`);
  const take = (id) => {
    const candidate = id ?? nextID();
    if (used.has(candidate)) throw new Error(`HOST_CALL_ID: the call id ${candidate} is already used in this session. Next step: let the harness make the id, or pass a new one`);
    used.add(candidate);
    return candidate;
  };
  const calls = [];
  const make = (call, codemode) => {
    const made = {
      tool: call.tool,
      input: call.input,
      id: take(call.id),
      codemode,
      sessionID: session.sessionID,
      agent: session.agent,
      messageID: session.messageID
    };
    calls.push(made);
    return made;
  };
  return {
    calls,
    topLevel: (call) => make(call, false),
    nested: (call) => make(call, true)
  };
}

// src/internal/host/mcp.ts
function discoveredProtocol(body) {
  if (typeof body === "object" && body !== null) {
    const protocol = body["protocol"];
    if (typeof protocol === "string" && protocol !== "") return protocol;
  }
  return "2026-07-28";
}
async function connectMcpServer(config, transport) {
  const sent = [];
  const initialize = async () => {
    sent.push("initialize");
    const answer = await transport.request("initialize", { protocolVersion: "legacy" });
    if (answer.status >= 200 && answer.status < 300) return { status: "initialized", protocol: "legacy", sent };
    return { status: "failed", code: answer.status, reason: `initialize answered ${answer.status}`, sent };
  };
  if (config.protocol === "legacy") return initialize();
  sent.push("server/discover");
  const discovered = await transport.request("server/discover");
  if (discovered.status >= 200 && discovered.status < 300) return { status: "discovered", protocol: discoveredProtocol(discovered.body), sent };
  if (discovered.status === 401 || discovered.status === 403) {
    return {
      status: "failed",
      code: discovered.status,
      reason: `the server rejected server/discover with ${discovered.status}; a ${discovered.status} ends the attempt and no initialize follows`,
      sent
    };
  }
  if (config.protocol === "2026-07-28") {
    return { status: "failed", code: discovered.status, reason: `server/discover answered ${discovered.status}`, sent };
  }
  return initialize();
}
function mcpAddress(config) {
  const address = config.url ?? config.command?.join(" ");
  if (address === void 0) throw new HostError("HOST_MCP", "the MCP server has no url and no command", "give the server a url, or a command for a local server");
  return address;
}

// src/internal/host/automation.ts
async function createAutomation(host, api, spec, options = {}) {
  if (host.kind === "sdk" && options.allowScheduler !== true) {
    return { status: "skipped", reason: "the embedded @opencode/sdk host never runs automations; only @opencode/server starts the scheduler" };
  }
  const created = await api.create(spec);
  return { status: "created", id: created.id };
}
function automationApi(client) {
  const api = client.experimental?.automation;
  if (api === void 0 || typeof api.create !== "function") {
    const legacy = client.experimental?.schedule !== void 0;
    throw new HostError(
      "HOST_API_GONE",
      legacy ? "experimental.schedule is gone from OpenCode 2.4" : "this host has no experimental.automation API",
      "create the automation with ctx.experimental.automation.create, which posts to /api/experimental/automation"
    );
  }
  return api;
}
async function runAutomation(host, api, id, options = {}) {
  if (host.kind === "sdk" && options.allowScheduler !== true) {
    return { status: "skipped", reason: "the embedded @opencode/sdk host never runs automations; only @opencode/server starts the scheduler" };
  }
  if (typeof api.run !== "function") {
    throw new HostError(
      "HOST_API_GONE",
      "this host has no experimental.automation.run, which OpenCode 2.4.5 adds",
      "run the automation with ctx.experimental.automation.run, which posts to /api/experimental/automation/:automationID/run"
    );
  }
  const answer = await api.run(id);
  return { status: "ran", id: answer?.id ?? id };
}

// src/internal/host/turn.ts
var TurnLog = class {
  started = /* @__PURE__ */ new Set();
  held = /* @__PURE__ */ new Map();
  order = [];
  seen = [];
  /** Accept one event. A start releases its turn's held steps after itself; an early step is held. */
  push(event) {
    this.seen.push(event);
    if (event.type === "tool.step" && !this.started.has(event.turnID)) {
      const held = this.held.get(event.turnID) ?? [];
      held.push(event);
      this.held.set(event.turnID, held);
      if (!this.order.includes(event.turnID)) this.order.push(event.turnID);
      return [];
    }
    if (event.type === "turn.start" && !this.started.has(event.turnID)) {
      this.started.add(event.turnID);
      const held = this.held.get(event.turnID) ?? [];
      this.held.delete(event.turnID);
      return [event, ...held];
    }
    return [event];
  }
  /** Whatever is still held, in arrival order, for a test that ends with a turn that never started. */
  flush() {
    const held = this.order.flatMap((turn) => this.held.get(turn) ?? []);
    this.held.clear();
    this.order.length = 0;
    return held;
  }
  /** Everything pushed, in arrival order, for a diagnostic. */
  get events() {
    return this.seen;
  }
};

// src/internal/host/index.ts
var SDK = ["@opencode", "sdk"].join("/");
var PLUGIN_HOST = ["@opencode", "plugin", "host"].join("/");
function packageRootOf(file) {
  let current2 = dirname(file);
  for (; ; ) {
    if (existsSync(join2(current2, "package.json"))) return current2;
    const up = dirname(current2);
    if (up === current2) throw new HostError("HOST_WORKER", "the conformance host cannot locate its worker entry", "reinstall plugin-contract with its dist directory");
    current2 = up;
  }
}
function workerEntryPath() {
  const current2 = fileURLToPath(import.meta.url);
  const root = packageRootOf(current2);
  const inSource = relative(root, current2).split(sep)[0] === "src";
  const entry = inSource ? join2(root, "src", "internal", "host", "worker-entry.ts") : join2(root, "dist", "internal", "host", "worker-entry.js");
  if (!existsSync(entry)) throw new HostError("HOST_WORKER", `the conformance host worker entry is missing at ${entry}`, "build plugin-contract with its worker entry");
  return entry;
}
function createWorkerWorkspace() {
  const root = mkdtempSync(join2(tmpdir(), "plugin-contract-host-"));
  const home = join2(root, "home");
  const tmp = join2(root, "tmp");
  const data2 = join2(root, "data");
  const config = join2(root, "config");
  const cache = join2(root, "cache");
  const state = join2(root, "state");
  for (const directory of [home, tmp, data2, config, cache, state]) mkdirSync(directory, { recursive: true, mode: 448 });
  return { root, home, tmp, data: data2, config, cache, state };
}
function workerEnvironment(workspace) {
  const env = {};
  for (const key of ["PATH", "LANG", "LC_ALL", "SystemRoot", "SYSTEMROOT", "ComSpec", "PATHEXT"]) {
    const value = process.env[key];
    if (value !== void 0) env[key] = value;
  }
  env["HOME"] = workspace.home;
  env["TMPDIR"] = workspace.tmp;
  env["TMP"] = workspace.tmp;
  env["TEMP"] = workspace.tmp;
  env["XDG_DATA_HOME"] = workspace.data;
  env["XDG_CONFIG_HOME"] = workspace.config;
  env["XDG_CACHE_HOME"] = workspace.cache;
  env["XDG_STATE_HOME"] = workspace.state;
  return env;
}
async function handleAdapterRequest(kind, payload, adapters, accounts) {
  if (!plainPayload(payload)) throw new Error("the worker sent a malformed adapter control");
  if (kind === "ask") {
    const ask = payload["ask"];
    if (adapters.answerAsk === void 0) return "deny";
    try {
      const decision = await adapters.answerAsk(ask);
      return decision === "approve" || decision === "deny" ? decision : "deny";
    } catch {
      return "deny";
    }
  }
  const callContext = payload["context"];
  const state = callContext.state;
  const effects = [];
  let uncertainFired = false;
  const recordEffect = (input) => {
    const effect = normalizeSyntheticEffect(input, {
      method: callContext.method,
      account: callContext.account,
      accounts,
      where: "recordEffect"
    });
    effects.push(effect);
    const armed = callContext.armedUncertain;
    if (armed !== void 0 && (armed === "*" || armed === callContext.method)) {
      uncertainFired = true;
      throw new SyntheticUncertainError();
    }
  };
  const context = {
    state,
    ...callContext.method === void 0 ? {} : { method: callContext.method },
    ...callContext.account === void 0 ? {} : { account: callContext.account },
    credentials: callContext.credentials,
    recordEffect
  };
  const finish = (extra) => ({
    state: context.state,
    effects,
    ...uncertainFired ? { uncertainFired: true } : {},
    ...extra
  });
  try {
    if (kind === "fetch") {
      const request = payload["request"];
      if (adapters.fetch === void 0) throw new Error("UNAVAILABLE: the synthetic provider fixture has no fetch handler. Next step: supply fetch in syntheticProviderFixture.");
      return finish({ response: await adapters.fetch(request, context) });
    }
    if (kind === "mcp-call") {
      const call = payload["call"];
      if (adapters.mcpCall === void 0) throw new Error("UNAVAILABLE: the synthetic provider fixture has no mcp.call handler. Next step: supply mcp.call in syntheticProviderFixture.");
      return finish({ output: await adapters.mcpCall(call, context) });
    }
    throw new Error(`the worker sent an unknown adapter control ${kind}`);
  } catch (error2) {
    return finish({ error: serializeAdapterError(error2) });
  }
}
function plainPayload(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function serializeAdapterError(error2) {
  const name = error2 instanceof Error ? error2.name : "Error";
  const message = error2 instanceof Error ? error2.message : String(error2);
  const code = typeof error2 === "object" && error2 !== null && typeof error2.code === "string" ? error2.code : void 0;
  const uncertain = error2 instanceof SyntheticUncertainError || name === "SyntheticUncertainError";
  return {
    name,
    message: message.slice(0, 500),
    ...code === void 0 ? {} : { code },
    ...uncertain ? { uncertain: true } : {}
  };
}
var RemoteSyntheticView = class {
  read;
  control;
  constructor(read, control) {
    this.read = read;
    this.control = control;
  }
  get plugin() {
    return this.read().plugin;
  }
  get accounts() {
    return this.read().accounts;
  }
  get inputs() {
    return this.read().inputs;
  }
  get expectedEffects() {
    return this.read().expectedEffects;
  }
  get state() {
    return this.read().state;
  }
  get effects() {
    return this.read().effects;
  }
  get requests() {
    return this.read().requests;
  }
  get prompts() {
    return this.read().prompts;
  }
  get mcpCalls() {
    return this.read().mcpCalls;
  }
  get providerErrors() {
    return this.read().providerErrors;
  }
  get mcpTools() {
    return this.read().mcpTools;
  }
  get hasMcpBackend() {
    return this.read().hasMcpBackend;
  }
  stateSnapshot() {
    return canonicalJson(this.state);
  }
  async resetState() {
    await this.control("resetState", []);
  }
  armUncertain(method) {
    void this.control("armUncertain", [method]).catch(() => void 0);
  }
  clearUncertain() {
    void this.control("clearUncertain", []).catch(() => void 0);
  }
};
async function createHost(options) {
  let serialized;
  let adapters = {};
  if (options.fixture !== void 0) {
    const spec = syntheticFixtureSpec(options.fixture);
    if (spec === void 0) {
      return emptyRun(options, void 0, "SYNTHETIC_FIXTURE_UNTRUSTED: the synthetic provider fixture was not created by syntheticProviderFixture. Next step: pass the factory's return value.");
    }
    if (spec.plugin !== options.pluginId) {
      return emptyRun(options, void 0, `SYNTHETIC_FIXTURE_MISMATCH: the synthetic provider fixture was built for ${spec.plugin}, not ${options.pluginId}. Next step: build it for this plugin.`);
    }
    const bundle = serializeSyntheticFixture(options.fixture);
    serialized = bundle.serialized;
    adapters = bundle.adapters;
  }
  let entryPath;
  try {
    entryPath = workerEntryPath();
  } catch (error2) {
    return emptyRun(options, void 0, error2 instanceof Error ? error2.message : String(error2));
  }
  const { fixture: _fixture, ...workerOptions } = options;
  void _fixture;
  const init = { options: workerOptions, ...serialized === void 0 ? {} : { synthetic: serialized } };
  let workspace;
  try {
    workspace = createWorkerWorkspace();
  } catch (error2) {
    return emptyRun(options, void 0, `HOST_WORKER: the conformance host worker workspace could not be created: ${error2 instanceof Error ? error2.message : String(error2)}`);
  }
  let workerRoot = workspace.root;
  const workerDataHome = workspace.data;
  const cleanupWorkspace = () => {
    if (workerRoot === void 0) return;
    const root = workerRoot;
    workerRoot = void 0;
    try {
      rmSync(root, { recursive: true, force: true });
    } catch {
    }
  };
  let worker;
  try {
    worker = fork(entryPath, [], {
      stdio: ["ignore", "ignore", "ignore", "ipc"],
      execArgv: [],
      env: workerEnvironment(workspace)
    });
  } catch (error2) {
    cleanupWorkspace();
    return emptyRun(options, void 0, `HOST_WORKER: the conformance host worker did not start: ${error2 instanceof Error ? error2.message : String(error2)}`);
  }
  const accounts = serialized?.accounts ?? [];
  let snapshot;
  let syntheticView;
  let dead = false;
  let closed = false;
  let exited = false;
  let resolveExit;
  const exitPromise = new Promise((resolve5) => {
    resolveExit = resolve5;
  });
  const markExited = () => {
    if (exited) return;
    exited = true;
    cleanupWorkspace();
    resolveExit?.();
  };
  const killWorker = () => {
    if (exited) return;
    try {
      worker.kill("SIGKILL");
    } catch {
    }
  };
  let commandID = 0;
  let tail = Promise.resolve();
  const pending = /* @__PURE__ */ new Map();
  const startupMs = Math.max(options.timeoutMs ?? 0, 6e4);
  const responseMs = options.timeoutMs === void 0 ? 1e4 : Math.max(options.timeoutMs, 1e3);
  const failPending = (error2) => {
    for (const [id, handler] of pending) {
      pending.delete(id);
      clearTimeout(handler.timer);
      handler.reject(error2);
    }
  };
  const stopWorker = (error2) => {
    dead = true;
    failPending(error2);
    killWorker();
  };
  const sendCommand = (name, args) => {
    const next = tail.then(
      () => new Promise((resolve5, reject) => {
        if (dead) {
          resolve5(unavailableCommand(name));
          return;
        }
        const id = ++commandID;
        const timer = setTimeout(() => {
          if (!pending.has(id)) return;
          stopWorker(
            new Error(
              `HOST_TIMEOUT: the conformance host worker did not answer ${name} within ${responseMs} ms; delivery and outcome are uncertain and the worker was stopped without re-dispatch. Next step: check the plugin for a hanging handler and rerun.`
            )
          );
        }, responseMs);
        const failDelivery = (error2) => {
          if (!pending.has(id)) return;
          const failure = error2 instanceof Error ? error2 : new Error(String(error2));
          stopWorker(
            new Error(
              `HOST_WORKER: sending ${name} to the conformance host worker failed (${failure.message}); delivery and outcome are uncertain and the command was not re-dispatched. Next step: rerun the check.`
            )
          );
        };
        pending.set(id, {
          resolve: (value) => resolve5(value),
          reject,
          timer
        });
        try {
          if (!worker.connected) throw new Error("the worker IPC channel is closed");
          worker.send({ type: "command", id, name, args }, (error2) => {
            if (error2 !== null && error2 !== void 0) failDelivery(error2);
          });
        } catch (error2) {
          failDelivery(error2);
        }
      })
    );
    tail = next.then(
      () => void 0,
      () => void 0
    );
    return next;
  };
  const control = (name, args) => sendCommand(name, args);
  return await new Promise((resolve5) => {
    let settled = false;
    const finishStartup = (run) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve5(run);
    };
    const timer = setTimeout(() => {
      if (settled) return;
      dead = true;
      failPending(new Error("the conformance host worker timed out during startup"));
      killWorker();
      finishStartup(emptyRun(options, void 0, `HOST_TIMEOUT: the conformance host worker did not become ready within ${startupMs} ms. Next step: check that @opencode/sdk 2.6.7 and the plugin entry are installed.`));
    }, startupMs);
    const buildRun = () => {
      const latest = () => {
        if (snapshot === void 0) throw new Error("the conformance host worker has no snapshot");
        return snapshot;
      };
      let cachedDefinition;
      const definitionOfSnapshot = () => {
        const id = latest().definitionId;
        if (id === void 0) return void 0;
        if (cachedDefinition === void 0) cachedDefinition = { id, setup: async () => void 0 };
        return cachedDefinition;
      };
      return {
        get host() {
          return "embedded-sdk";
        },
        get version() {
          return latest().version;
        },
        get entry() {
          return latest().entry;
        },
        get definition() {
          return definitionOfSnapshot();
        },
        get namespace() {
          return latest().namespace;
        },
        get tools() {
          return latest().tools;
        },
        get rpc() {
          return latest().rpc;
        },
        get agents() {
          return latest().agents;
        },
        get asks() {
          return latest().asks;
        },
        get calls() {
          return latest().calls;
        },
        get principal() {
          return latest().principal;
        },
        get refusal() {
          return latest().refusal;
        },
        get failure() {
          return latest().failure;
        },
        get sessionID() {
          return latest().sessionID;
        },
        get promptedAsks() {
          return latest().promptedAsks;
        },
        get providerRefusals() {
          return latest().providerRefusals;
        },
        get dataHome() {
          return workerDataHome;
        },
        get synthetic() {
          return syntheticView;
        },
        async call(method, input, callOptions = {}) {
          try {
            return await sendCommand("call", [method, input, callOptions]);
          } catch (error2) {
            return unavailableAnswer(error2);
          }
        },
        async invokeTool(permission, input, invokeOptions = {}) {
          try {
            return await sendCommand("invokeTool", [permission, input, invokeOptions]);
          } catch (error2) {
            return unavailableAnswer(error2);
          }
        },
        async invokeMcp(input) {
          try {
            return await sendCommand("invokeMcp", [input]);
          } catch (error2) {
            return unavailableAnswer(error2);
          }
        },
        async session(rules) {
          try {
            return await sendCommand("session", [rules]);
          } catch {
            return "";
          }
        },
        async assert(input) {
          try {
            return await sendCommand("assert", [input]);
          } catch (error2) {
            const message = error2 instanceof Error ? error2.message : String(error2);
            return { ok: false, code: message.startsWith("HOST_TIMEOUT:") ? "HOST_TIMEOUT" : "HOST_WORKER", message };
          }
        },
        async close() {
          if (closed) return;
          closed = true;
          const closeCommand = dead ? Promise.resolve() : sendCommand("close", []).catch(() => void 0);
          await Promise.race([closeCommand, new Promise((done) => setTimeout(done, 2e3))]);
          dead = true;
          failPending(new Error("the conformance host worker closed"));
          if (!exited) await Promise.race([exitPromise, new Promise((done) => setTimeout(done, 1e3))]);
          if (!exited) {
            killWorker();
            await Promise.race([exitPromise, new Promise((done) => setTimeout(done, 500))]);
          }
        }
      };
    };
    const postWorkerMessage = (message) => {
      if (dead || !worker.connected) return;
      const fail = (error2) => {
        const failure = error2 instanceof Error ? error2 : new Error(String(error2));
        stopWorker(
          new Error(
            `HOST_WORKER: sending a response to the conformance host worker failed (${failure.message}); delivery and outcome are uncertain and the worker was stopped without re-dispatch. Next step: rerun the check.`
          )
        );
      };
      try {
        worker.send(message, (error2) => {
          if (error2 !== null && error2 !== void 0) fail(error2);
        });
      } catch (error2) {
        fail(error2);
      }
    };
    const onMessage = (message) => {
      if (dead || !plainPayload(message)) return;
      const type = message["type"];
      if (type === "adapter-request") {
        if (closed) return;
        const id = message["id"];
        const kind = typeof message["kind"] === "string" ? message["kind"] : "";
        const payload = message["payload"];
        if (id === void 0) return;
        void handleAdapterRequest(kind, payload, adapters, accounts).then((value) => {
          postWorkerMessage({ type: "adapter-response", id, ok: true, value });
        }).catch((error2) => {
          postWorkerMessage({ type: "adapter-response", id, ok: false, error: serializeAdapterError(error2) });
        });
        return;
      }
      if (type === "ready") {
        if (settled) return;
        const next = message["snapshot"];
        snapshot = next;
        if (next.synthetic !== void 0) {
          const remote = new RemoteSyntheticView(
            () => {
              if (snapshot?.synthetic === void 0) throw new Error("the synthetic provider snapshot is unavailable");
              return snapshot.synthetic;
            },
            (name, args) => control(name, args)
          );
          syntheticView = remote;
        }
        finishStartup(buildRun());
        return;
      }
      if (type === "command-result") {
        const id = typeof message["id"] === "number" ? message["id"] : void 0;
        if (id === void 0) return;
        const handler = pending.get(id);
        if (handler === void 0) return;
        pending.delete(id);
        clearTimeout(handler.timer);
        if (plainPayload(message["snapshot"])) snapshot = message["snapshot"];
        if (message["ok"] === true) handler.resolve(message["value"]);
        else {
          const error2 = plainPayload(message["error"]) ? message["error"] : void 0;
          handler.reject(new Error(typeof error2?.["message"] === "string" ? error2["message"] : "the conformance host worker command failed"));
        }
      }
    };
    worker.on("message", onMessage);
    worker.on("error", (error2) => {
      const failure = error2 instanceof Error ? error2 : new Error(String(error2));
      dead = true;
      failPending(failure);
      if (!settled) {
        finishStartup(emptyRun(options, void 0, `HOST_WORKER: the conformance host worker failed: ${failure.message}`));
      }
      if (worker.pid === void 0 || worker.exitCode !== null || worker.signalCode !== null) {
        markExited();
      } else {
        killWorker();
      }
    });
    worker.on("exit", (code) => {
      dead = true;
      markExited();
      failPending(new Error(`the conformance host worker exited (${code})`));
      if (!settled) {
        finishStartup(emptyRun(options, void 0, `HOST_WORKER: the conformance host worker exited before ready (${code})`));
      }
    });
    const failInit = (error2) => {
      const failure = error2 instanceof Error ? error2 : new Error(String(error2));
      const message = `HOST_WORKER: sending init to the conformance host worker failed (${failure.message}); delivery is uncertain and it was not re-dispatched. Next step: rerun the check.`;
      dead = true;
      failPending(new Error(message));
      if (!settled) finishStartup(emptyRun(options, void 0, message));
      if (worker.pid === void 0 || worker.exitCode !== null || worker.signalCode !== null) markExited();
      else killWorker();
    };
    try {
      if (!worker.connected) throw new Error("the worker IPC channel is closed");
      worker.send({ type: "init", init }, (error2) => {
        if (error2 !== null && error2 !== void 0) failInit(error2);
      });
    } catch (error2) {
      failInit(error2);
      return;
    }
  });
}
function unavailableCommand(name) {
  if (name === "session") return "";
  if (name === "assert") return { ok: false, code: "HOST_WORKER", message: "the conformance host worker is not available" };
  if (name === "resetState" || name === "armUncertain" || name === "clearUncertain" || name === "close") return void 0;
  return { ok: false, code: "HOST_WORKER", message: "the conformance host worker is not available" };
}
function unavailableAnswer(error2) {
  const message = error2 instanceof Error ? error2.message : String(error2);
  const code = message.startsWith("HOST_TIMEOUT:") ? "HOST_TIMEOUT" : "HOST_WORKER";
  const secrets = secretKinds(message);
  return {
    ok: false,
    code,
    message: secrets.length === 0 ? message.slice(0, 300) : `the host's error held a secret (${secrets.join(", ")}), which the kit did not print`
  };
}
function emptyRun(options, entry, failure) {
  return {
    host: "embedded-sdk",
    version: options.version,
    ...entry === void 0 ? {} : { entry },
    tools: [],
    agents: [],
    asks: [],
    promptedAsks: [],
    providerRefusals: [],
    calls: [],
    failure,
    async call() {
      return { ok: false, code: "UNAVAILABLE", message: failure };
    },
    async invokeTool() {
      return { ok: false, code: "UNAVAILABLE", message: failure };
    },
    async invokeMcp() {
      return { ok: false, code: "UNAVAILABLE", message: failure };
    },
    async session() {
      return "";
    },
    async assert() {
      return { ok: false, code: "UNAVAILABLE", message: failure };
    },
    async close() {
    }
  };
}

// src/internal/conformance/static.ts
import { isUtf8 } from "node:buffer";
import { createHash } from "node:crypto";
import { existsSync as existsSync2, lstatSync, readFileSync as readFileSync3, realpathSync as realpathSync2, readdirSync } from "node:fs";
import { basename, join as join4, relative as relative2, resolve as resolve2, sep as sep2 } from "node:path";

// src/internal/conformance/docs.ts
import { readFileSync as readFileSync2 } from "node:fs";
import { join as join3 } from "node:path";
var DOC_FILES = [
  { file: "README.md", sections: ["capabilities", "errors"] },
  { file: "docs/capabilities.md", sections: ["capabilities"] },
  { file: "docs/configuration.md", sections: ["configuration"] },
  { file: "docs/accounts.md", sections: ["accounts"] },
  { file: "docs/automations.md", sections: ["automations"] }
];
var CODE_MEANING = {
  NEEDS_SIGN_IN: "the account is not signed in",
  SCOPE_MISSING: "the call needs a scope the person has not confirmed",
  ACCOUNT_REQUIRED: "the plugin serves several accounts and the call names none",
  ACCOUNT_UNKNOWN: "the call names an alias the plugin does not serve",
  ACCOUNT_MISMATCH: "the item belongs to another account",
  CURSOR_INVALID: "the cursor is malformed, or belongs to another source, account or scope",
  CURSOR_EXPIRED: "the provider no longer keeps the history the cursor names",
  RATE_LIMITED: "the provider asked the plugin to slow down",
  BUDGET_EXCEEDED: "the read would cost more than the person allows",
  SOURCE_DISABLED: "the person turned this source or action off",
  TOO_LARGE: "the answer is larger than the source's maxBytes",
  INPUT_INVALID: "the input does not match the method's schema",
  SOURCE_UNKNOWN: "the plugin declares no such source",
  SCHEMA_VIOLATION: "an answer does not keep the contract's shape",
  PERMISSION_DENIED: "the person's grant does not cover the call, or the person declined the change",
  PLAN_INVALID: "the plan is missing, or belongs to another method",
  PLAN_USED: "the plan is already in flight or failed after starting",
  GRANT_INVALID: "the action grant did not verify, or was already spent",
  HOST_UNTESTED: "OpenCode is outside the plugin's tested range",
  OPTIONS_INVALID: "the plugin's options do not match their schema",
  UNAVAILABLE: "the provider could not be reached"
};
var cell = (value) => String(value ?? "").replace(/\|/g, "\\|").replace(/\s+/g, " ").trim();
function list(values) {
  return values === void 0 || values.length === 0 ? "none" : values.map((value) => `\`${cell(value)}\``).join(", ");
}
function renderGeneratedDocs(manifest) {
  return {
    capabilities: renderCapabilities(manifest),
    errors: renderErrors(manifest),
    configuration: renderConfiguration(manifest),
    accounts: renderAccounts(manifest),
    automations: renderAutomations(manifest)
  };
}
function renderCapabilities(manifest) {
  const methods = ["| Method | Class | Accounts | Operations |", "|---|---|---|---|"];
  for (const [method, item] of Object.entries(manifest.methods)) {
    methods.push(`| \`${cell(method)}\` | ${cell(item.class)} | ${item.accounts ?? "none"} | ${list(item.operations)} |`);
  }
  const sources = ["| Source | Kind | Reads or output | Method | Category | Private | Operations | Cost |", "|---|---|---|---|---|---|---|---|"];
  for (const source of manifest.sources) {
    sources.push(`| \`${cell(source.id)}\` | ${source.kind} | \`${cell(source.kind === "events" ? source.reads : source.output)}\` | \`${cell(source.method)}\` | ${source.category} | ${source.private} | ${list(source.operations)} | ${source.cost.class} |`);
  }
  const actions = ["| Action | Effects | Preview | Commit |", "|---|---|---|---|"];
  for (const action of manifest.actions) {
    actions.push(`| \`${cell(action.id)}\` | ${action.effects.join(", ")} | \`${cell(action.preview)}\` | \`${cell(action.commit)}\` |`);
  }
  const events = Object.keys(manifest.events);
  return [
    "### Methods",
    "",
    ...methods,
    "",
    "### Sources",
    "",
    ...sources,
    "",
    "### Actions",
    "",
    actions.length > 2 ? actions.join("\n") : "None.",
    "",
    "### Bus events",
    "",
    events.length === 0 ? "None." : events.map((event) => `\`rpc.${manifest.plugin.name}.${event}\``).join(", ")
  ].join("\n");
}
function renderErrors(manifest) {
  const rows = ["| Code | Meaning |", "|---|---|"];
  for (const name of ERROR_CODES) rows.push(`| \`${name}\` | ${CODE_MEANING[name] ?? "a failure the contract defines"} |`);
  for (const [name, item] of Object.entries(manifest.errors ?? {})) rows.push(`| \`${cell(name)}\` | ${cell(item.meaning)}, shown in ${item.surface} |`);
  return rows.join("\n");
}
function typeOf(schema) {
  if (Array.isArray(schema["enum"])) return schema["enum"].map((value) => `\`${cell(value)}\``).join(" \\| ");
  if (Array.isArray(schema["type"])) return schema["type"].map(cell).join(" \\| ");
  if (typeof schema["type"] === "string") return cell(schema["type"]);
  if (schema["$ref"] !== void 0) return "profile";
  return "value";
}
function renderConfiguration(manifest) {
  const properties = manifest.options["properties"];
  if (properties === void 0) return "The plugin declares no options.";
  const rows = ["| Option | Type | Default | Description |", "|---|---|---|---|"];
  for (const [name, schema] of Object.entries(properties)) {
    const described = schema["description"] ?? schema["title"] ?? "";
    rows.push(`| \`${cell(name)}\` | ${typeOf(schema)} | ${schema["default"] === void 0 ? "none" : `\`${cell(JSON.stringify(schema["default"]))}\``} | ${cell(described)} |`);
  }
  return rows.join("\n");
}
function renderAccounts(manifest) {
  const info = manifest.accounts;
  if (info === void 0) return "The plugin signs in to nothing.";
  const options = manifest.options;
  const properties = options["properties"] ?? {};
  const accounts = properties["accounts"] ?? {};
  const profile = accounts["additionalProperties"] ?? {};
  const fields = profile["properties"] ?? {};
  const rows = ["| Field | Type | Required |", "|---|---|---|"];
  const required = Array.isArray(profile["required"]) ? profile["required"] : [];
  for (const [field, schema] of Object.entries(fields)) rows.push(`| \`${cell(field)}\` | ${typeOf(schema)} | ${required.includes(field) ? "yes" : "no"} |`);
  return [
    `Accounts are held by the **${info.via}** mechanism: ${info.via === "integration" ? "the plugin holds the credentials" : info.via === "mcp" ? "the vendor's MCP server holds them" : "the machine's own identity"}.`,
    "",
    fields === void 0 || Object.keys(fields).length === 0 ? "The profile has no fields." : rows.join("\n")
  ].join("\n");
}
function renderAutomations(manifest) {
  const events = manifest.sources.filter((source) => source.kind === "events");
  if (events.length === 0) return "The plugin declares no events source.";
  const rows = ["| Source | Method | Provider floor | Suggested | Signals |", "|---|---|---|---|---|"];
  for (const source of events) {
    const cadence = source.cadence;
    rows.push(
      `| \`${cell(source.id)}\` | \`tools.${manifest.plugin.name}.${cell(source.method)}\` | ${cadence?.providerMinMinutes === void 0 ? "none" : `${cadence.providerMinMinutes} min`} | ${cadence?.suggestMinutes === void 0 ? "none" : `${cadence.suggestMinutes} min`} | ${list(source.signals)} |`
    );
  }
  return rows.join("\n");
}
var START = (section) => `<!-- generated:${section} -->`;
var END = (section) => `<!-- /generated:${section} -->`;
function block(text, section) {
  const start = text.indexOf(START(section));
  const end = text.indexOf(END(section));
  if (start < 0 && end < 0) return { problem: `has no ${START(section)} block` };
  if (start < 0) return { problem: `closes ${section} without opening it` };
  if (end < 0) return { problem: `opens ${section} without closing it` };
  if (end < start) return { problem: `closes ${section} before opening it` };
  return { body: text.slice(start + START(section).length, end) };
}
var normalise = (text) => text.replace(/\r\n/g, "\n").split("\n").map((line) => line.trimEnd()).join("\n").trim();
var driftId = (section) => `T0.docs-${section}`;
function docsFindings(directory, manifest) {
  const findings = [];
  const rendered = renderGeneratedDocs(manifest);
  for (const doc of DOC_FILES) {
    const path = join3(directory, doc.file);
    let text;
    try {
      text = readFileSync2(path, "utf8");
    } catch {
      continue;
    }
    for (const section of doc.sections) {
      if (section === "accounts" && manifest.accounts === void 0) continue;
      if (section === "automations" && !manifest.sources.some((source) => source.kind === "events")) continue;
      const found = block(text, section);
      if (found.problem !== void 0) {
        findings.push(error(driftId(section), `${doc.file} ${found.problem}, so its ${section} section is not generated from the manifest`, { path: doc.file, fix: `Add ${START(section)} and ${END(section)} around the generated section, then run plugin-kit docs.` }));
        continue;
      }
      if (normalise(found.body ?? "") === normalise(rendered[section])) continue;
      findings.push(error(driftId(section), `${doc.file}'s ${section} section does not match capabilities: run plugin-kit docs`, { path: doc.file, fix: "Run plugin-kit docs and commit the result." }));
    }
    for (const match of text.matchAll(/<!-- generated:([a-z-]+) -->/g)) {
      const section = match[1] ?? "";
      if (doc.sections.includes(section)) continue;
      findings.push(warning("T0.docs-section", `${doc.file} carries a generated ${section} block, which is not a section this file generates`, { path: doc.file }));
    }
  }
  return findings;
}

// src/internal/conformance/frontmatter.ts
var import_js_yaml = __toESM(require_js_yaml2(), 1);
var FrontmatterError = class extends Error {
  constructor(message) {
    super(message);
    this.name = "FrontmatterError";
  }
};
function stripOneTerminalLineBreak(value) {
  return String(value ?? "").replace(/\n$/, "");
}
function parseStrictFrontmatter(text) {
  const original = String(text ?? "");
  const normalized = original.replace(/\r\n/g, "\n");
  if (!normalized.startsWith("---\n")) throw new FrontmatterError("missing YAML frontmatter opening ---");
  const lines = normalized.split("\n");
  let close = -1;
  for (let index = 1; index < lines.length; index++) {
    const line = lines[index];
    if (line === "---") {
      close = index;
      break;
    }
    if (line.startsWith("---")) throw new FrontmatterError("malformed YAML frontmatter closing ---");
  }
  if (close < 0) throw new FrontmatterError("missing YAML frontmatter closing ---");
  const headerLines = lines.slice(1, close);
  const header = headerLines.length > 0 ? `${headerLines.join("\n")}
` : "";
  const body = lines.slice(close + 1).join("\n");
  let parsed;
  try {
    parsed = import_js_yaml.default.safeLoad(header, { filename: "frontmatter", schema: import_js_yaml.default.DEFAULT_SAFE_SCHEMA });
  } catch (error2) {
    const held = error2;
    const reason = typeof held?.reason === "string" ? held.reason : typeof held?.message === "string" ? held.message : String(error2);
    throw new FrontmatterError(`invalid YAML frontmatter: ${reason}`);
  }
  if (parsed === void 0 || parsed === null) return { fields: {}, body, raw: normalized };
  if (typeof parsed !== "object" || Array.isArray(parsed)) throw new FrontmatterError("YAML frontmatter must be a mapping");
  return { fields: parsed, body, raw: normalized };
}

// src/internal/conformance/references.ts
var VERBS = /^(get|search|list|create|delete|update|add|remove|follow|unfollow|like|unlike|post|article|send|set|pin|unpin|accept|archive|cancel|schedule|mute|block|upload|repost|quote|bookmark|plan|attach|ingest|read|write|export|import|download|open|close|start|stop|run|fetch|save|edit|move|copy|share|invite|reply|forward|draft|complete|resolve|steer|investigate|refresh|login|logout|sign|status|probe|undo|apply|preview|commit)_[A-Za-z0-9_]+$/;
var PARAM_SUFFIX = /_(id|ids|time|fields|count|token|url|text|key|state|name|type|version|mode|path|query|limit|options|args|value|values|date|status|scope|server|account|email|handle|channel|file|files|message|messages|body|title|description|format|page|pages|size|offset|cursor|sort|order|filter|data|content|from|to|subject|label|labels|code|number|num|reason|role|roles|permission|permissions)$/;
var DOMAIN_TLDS = /* @__PURE__ */ new Set([
  "com",
  "org",
  "net",
  "io",
  "gov",
  "edu",
  "co",
  "ai",
  "dev",
  "app",
  "uk",
  "us",
  "eu",
  "ca",
  "de",
  "fr",
  "jp",
  "au",
  "info",
  "biz",
  "me",
  "tv",
  "xyz",
  "cloud",
  "site",
  "online",
  "tech",
  "store",
  "shop"
]);
var EXAMPLE_TLD = "example";
var lower = (value) => String(value ?? "").toLowerCase();
var lastSegment = (value) => value.split(".").at(-1) ?? "";
var escapeRegExp = (value) => value.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
function wildcardMatches(template, name) {
  const text = String(template);
  if (!text.includes("*")) return false;
  const re = new RegExp(`^${escapeRegExp(text).replace(/\*/g, ".*")}$`, "i");
  return re.test(String(name));
}
function manifestReferenceIndex(manifest) {
  const pluginName = manifest.plugin.name;
  const exact = /* @__PURE__ */ new Map();
  const wildcards = [];
  const add = (value, entry) => {
    if (value === void 0 || value === "") return;
    const key = lower(value);
    if (!exact.has(key)) exact.set(key, entry);
  };
  const addMethod = (method) => {
    if (method.includes("*")) {
      wildcards.push({ template: method, id: method });
      exact.set(lower(method), { kind: "wildcard", id: method });
      exact.set(lower(`${pluginName}.${method}`), { kind: "wildcard", id: method });
      return;
    }
    if (method.startsWith("mcp:")) {
      const tool = method.slice("mcp:".length);
      const entry2 = { kind: "tool", id: `${pluginName}.${method}`, name: tool };
      for (const value of [method, tool, `${pluginName}.${tool}`, `${pluginName}_${tool}`, `${pluginName}.${method}`, `${pluginName}_${method}`]) add(value, entry2);
      return;
    }
    const entry = { kind: "tool", id: `${pluginName}.${method}`, name: method };
    for (const value of [method, `${pluginName}.${method}`, `${pluginName}_${method}`, `${pluginName}:${method}`]) add(value, entry);
  };
  for (const method of Object.keys(manifest.methods)) {
    addMethod(method);
    if (!method.startsWith("mcp:")) add(`rpc.${pluginName}.${method}`, { kind: "rpc", id: `rpc.${pluginName}.${method}` });
  }
  for (const event of Object.keys(manifest.events)) add(`rpc.${pluginName}.${event}`, { kind: "rpc", id: `rpc.${pluginName}.${event}` });
  for (const guest of manifest.guestTools ?? []) {
    const entry = { kind: "tool", id: `${pluginName}.${guest}`, name: guest };
    for (const value of [guest, `${pluginName}_${guest}`, `${pluginName}.${guest}`]) add(value, entry);
  }
  for (const action of manifest.actions) add(action.id, { kind: "action", id: action.id });
  for (const source of manifest.sources) {
    add(source.id, { kind: "source", id: source.id });
    if (source.service !== void 0) add(source.service.id, { kind: "service", id: source.service.id });
    if (source.kind === "events") {
      for (const detail of source.details ?? []) add(detail.id, { kind: "detail", id: detail.id });
    }
  }
  const addOperations = (operations) => {
    for (const operation of operations ?? []) add(operation, { kind: "operation", id: operation });
  };
  for (const method of Object.values(manifest.methods)) addOperations(method.operations);
  for (const source of manifest.sources) {
    addOperations(source.operations);
    addOperations(source.scope?.suggest?.operations);
  }
  return {
    exact,
    wildcards,
    pluginAliases: [pluginName],
    namespaces: /* @__PURE__ */ new Set([lower(pluginName)]),
    mcpWildcard: Object.hasOwn(manifest.methods, "mcp:*")
  };
}
function extractReferences(text) {
  const raw = String(text ?? "");
  const found = [];
  const seen = /* @__PURE__ */ new Set();
  const push = (value, index) => {
    if (!value || seen.has(`${index}:${value}`)) return;
    seen.add(`${index}:${value}`);
    found.push({ raw: value, index });
  };
  for (const match of raw.matchAll(/`([A-Za-z][A-Za-z0-9_.:\-*]*)`/g)) push(match[1], match.index ?? 0);
  for (const match of raw.matchAll(/\btools\.[a-z0-9-]+\.[A-Za-z][A-Za-z0-9_.:-]*/g)) {
    const next = raw[(match.index ?? 0) + match[0].length] ?? "";
    if (/[$<{]/.test(next)) continue;
    push(match[0].replace(/[.,;:]+$/, ""), match.index ?? 0);
  }
  return found;
}
function resolveReference(raw, index) {
  const token = String(raw ?? "");
  if (!token) return { ok: false, raw, kind: "invalid", why: "empty reference" };
  if (/[<>{}]/.test(token)) return { ok: true, raw, kind: "ignored", why: "typed placeholder" };
  if (/^[A-Z0-9_]+$/.test(token)) return { ok: true, raw, kind: "ignored", why: "constant-like token" };
  if (token.includes("@") || token.includes("/")) return { ok: true, raw, kind: "ignored", why: "package, email or path-like token" };
  const hit = index.exact.get(lower(token));
  if (hit !== void 0) return { ok: true, raw, kind: hit.kind, entry: hit };
  for (const wildcard of index.wildcards) {
    if (lower(wildcard.template) === lower(token) || wildcardMatches(wildcard.template, token)) {
      return { ok: true, raw, kind: "wildcard", entry: { kind: "wildcard", id: wildcard.id ?? wildcard.template } };
    }
  }
  const last = lastSegment(token).toLowerCase();
  const looksDomain = !token.startsWith("tools.") && /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(token) && (DOMAIN_TLDS.has(last) || last === EXAMPLE_TLD);
  if (token.startsWith("tools.")) {
    const match = /^tools\.([A-Za-z0-9-]+)\.(.+)$/.exec(token);
    if (match !== null) {
      const namespace = lower(match[1]);
      if (!index.namespaces.has(namespace)) {
        const expected = [...index.namespaces].sort().join(", ") || "the plugin namespace";
        return { ok: false, raw, kind: "stale", why: `foreign namespace ${JSON.stringify(match[1])}; expected ${expected}` };
      }
      const rest = (match[2] ?? "").replace(/[.,;:]+$/, "");
      const restHit = index.exact.get(lower(rest));
      if (restHit !== void 0) return { ok: true, raw, kind: restHit.kind, entry: restHit };
      if (index.mcpWildcard) return { ok: true, raw, kind: "wildcard", entry: { kind: "wildcard", id: "mcp:*" } };
      return { ok: false, raw, kind: "stale", why: `no declared tool or method named ${JSON.stringify(rest)}` };
    }
    return { ok: false, raw, kind: "stale", why: "malformed tools.<namespace>.<name> reference" };
  }
  if (looksDomain) return { ok: true, raw, kind: "domain", why: "domain in context" };
  for (const prefix of [...index.pluginAliases].sort((a, b) => b.length - a.length)) {
    for (const separator of [".", "_"]) {
      const head = `${prefix}${separator}`;
      if (!token.toLowerCase().startsWith(head.toLowerCase())) continue;
      const rest = token.slice(head.length);
      const restHit = index.exact.get(lower(rest));
      if (restHit !== void 0) return { ok: true, raw, kind: restHit.kind, entry: restHit };
      if (index.mcpWildcard) return { ok: true, raw, kind: "wildcard", entry: { kind: "wildcard", id: "mcp:*" } };
      if (PARAM_SUFFIX.test(token) || PARAM_SUFFIX.test(rest)) return { ok: true, raw, kind: "ignored", why: "parameter-like name" };
      return { ok: false, raw, kind: "stale", why: `no declared tool or method named ${JSON.stringify(rest)} under ${prefix}${separator}` };
    }
  }
  if (token.includes(".")) {
    const head = token.split(".")[0] ?? "";
    if (index.pluginAliases.some((prefix) => lower(prefix) === lower(head))) {
      return { ok: false, raw, kind: "stale", why: `no declared tool or method named ${JSON.stringify(token)}` };
    }
    const rest = token.split(".").slice(1).join(".");
    if (index.exact.has(lower(rest))) return { ok: false, raw, kind: "stale", why: `foreign namespace ${JSON.stringify(head)} for ${JSON.stringify(rest)}` };
    return { ok: true, raw, kind: "ignored", why: "dotted non-plugin token" };
  }
  if (VERBS.test(token)) {
    if (PARAM_SUFFIX.test(token)) return { ok: true, raw, kind: "ignored", why: "parameter-like name" };
    return { ok: false, raw, kind: "stale", why: `no declared tool named ${JSON.stringify(token)}` };
  }
  if (token.includes("_")) {
    const head = token.split("_")[0] ?? "";
    if (index.pluginAliases.some((prefix) => lower(prefix) === lower(head))) {
      return { ok: false, raw, kind: "stale", why: `no declared tool named ${JSON.stringify(token)}` };
    }
    if (PARAM_SUFFIX.test(token)) return { ok: true, raw, kind: "ignored", why: "parameter-like name" };
  }
  return { ok: true, raw, kind: "ignored", why: "not a tool-shaped name" };
}
function referenceProblems(text, index) {
  const problems = [];
  for (const { raw } of extractReferences(text)) {
    const result = resolveReference(raw, index);
    if (!result.ok) problems.push({ raw, kind: result.kind, why: result.why ?? result.kind });
  }
  return problems;
}

// src/internal/conformance/static.ts
var NAMESPACE_LINE_MAX = 400;
var SKILL_DESCRIPTION_MAX = 300;
var IGNORED_DIRECTORIES = /* @__PURE__ */ new Set(["node_modules", ".git", ".venv", "venv", "__pycache__"]);
function frontmatterProblem(cause) {
  const message = cause instanceof Error ? cause.message : String(cause);
  return message.split("\n")[0]?.slice(0, 160) ?? "the YAML parser rejected it";
}
function pathKind(path) {
  try {
    const stat = lstatSync(path);
    if (stat.isSymbolicLink()) return "symlink";
    if (stat.isDirectory()) return "directory";
    if (stat.isFile()) return "file";
    return "other";
  } catch {
    return "missing";
  }
}
function ignoredSkillEntry(entry) {
  return entry.startsWith(".") || IGNORED_DIRECTORIES.has(entry);
}
function readSkill(directory, id, file, path) {
  const bytes = readFileSync3(path);
  if (!isUtf8(bytes)) return { file, id, problem: "SKILL.md must be UTF-8" };
  const text = bytes.toString("utf8");
  let fields;
  let body;
  try {
    const parsed = parseStrictFrontmatter(text);
    fields = parsed.fields;
    body = parsed.body;
  } catch (cause) {
    const message = frontmatterProblem(cause);
    const problem = message.startsWith("missing YAML frontmatter") || message.startsWith("malformed YAML frontmatter") ? message : message.startsWith("YAML frontmatter must be") ? message : `front matter is not valid YAML: ${message}`;
    return { file, id, problem };
  }
  const rawName = fields["name"];
  const rawDescription = fields["description"];
  if (rawName !== void 0 && typeof rawName !== "string") {
    return { file, id, problem: "name in front matter must be a string" };
  }
  if (rawDescription !== void 0 && typeof rawDescription !== "string") {
    return { file, id, problem: "description in front matter must be a string" };
  }
  const description = typeof rawDescription === "string" ? stripOneTerminalLineBreak(rawDescription) : void 0;
  return {
    file,
    id,
    ...typeof rawName === "string" ? { name: rawName } : {},
    ...description === void 0 ? {} : { description },
    body
  };
}
function scanSkills(directory) {
  const root = join4(directory, "skills");
  const skills = [];
  const layout = [];
  const candidates = /* @__PURE__ */ new Map();
  const addCandidate = (id, file) => {
    const files = candidates.get(id);
    if (files === void 0) candidates.set(id, [file]);
    else files.push(file);
  };
  const rootKind = pathKind(root);
  if (rootKind === "missing") return { skills, layout };
  if (rootKind !== "directory") {
    layout.push({
      file: "skills",
      message: rootKind === "symlink" ? "skills is a symbolic link; it must be an ordinary directory in the package" : "skills is not a directory; it must be an ordinary directory in the package",
      fix: "Replace skills with an ordinary directory holding top-level skills/<id>/SKILL.md directories."
    });
    return { skills, layout };
  }
  const scanNested = (at2, rel) => {
    let entries;
    try {
      entries = readdirSync(at2).sort();
    } catch {
      return;
    }
    if (entries.includes("SKILL.md")) {
      const markerKind = pathKind(join4(at2, "SKILL.md"));
      if (markerKind === "file") {
        const file = `${rel}/SKILL.md`;
        const id = basename(at2);
        addCandidate(id, file);
        layout.push({
          file,
          message: `${file} is a nested skill; only top-level skills/<id>/SKILL.md is supported`,
          fix: `Move it to skills/${id}/SKILL.md or keep it as a supporting resource inside a top-level skill.`
        });
        return;
      }
      if (markerKind === "symlink") {
        const file = `${rel}/SKILL.md`;
        layout.push({
          file,
          message: `${file} is a symbolic link; skills must be ordinary files in the package`,
          fix: "Replace the symbolic link with the skill file it points to."
        });
        return;
      }
    }
    for (const entry of entries) {
      if (entry === "SKILL.md") continue;
      const child = join4(at2, entry);
      const relChild = `${rel}/${entry}`;
      const kind = pathKind(child);
      if (kind === "symlink") {
        layout.push({
          file: relChild,
          message: `${relChild} is a symbolic link; skills and their supporting resources must be ordinary files in the package`,
          fix: "Replace the symbolic link with the file or directory it points to."
        });
        continue;
      }
      if (kind === "directory") scanNested(child, relChild);
    }
  };
  for (const entry of readdirSync(root).sort()) {
    const at2 = join4(root, entry);
    const rel = `skills/${entry}`;
    const kind = pathKind(at2);
    if (kind === "symlink") {
      layout.push({
        file: rel,
        message: `${rel} is a symbolic link; skills and their supporting resources must be ordinary files in the package`,
        fix: "Replace the symbolic link with the file or directory it points to."
      });
      continue;
    }
    if (kind === "file" && entry.endsWith(".md")) {
      const id = entry === "SKILL.md" ? basename(root) : basename(entry, ".md");
      addCandidate(id, rel);
      layout.push({
        file: rel,
        message: `${rel} is a top-level skill file; only skills/<id>/SKILL.md is supported, and stock OpenCode would discover this as a separate skill`,
        fix: `Move the content into skills/${id}/SKILL.md with matching front matter, or remove the file.`
      });
      continue;
    }
    if (kind !== "directory") continue;
    if (ignoredSkillEntry(entry)) {
      layout.push({
        file: rel,
        message: `${rel} is a hidden or ignored directory; skills must be top-level and visible`,
        fix: "Move the skill to a visible top-level skills/<id>/SKILL.md directory, or remove the directory."
      });
      continue;
    }
    const skillPath = join4(at2, "SKILL.md");
    const skillKind = pathKind(skillPath);
    if (skillKind === "file") {
      const file = `${rel}/SKILL.md`;
      addCandidate(entry, file);
      skills.push(readSkill(directory, entry, file, skillPath));
      const markSymlinks = (current2, prefix) => {
        let children;
        try {
          children = readdirSync(current2).sort();
        } catch {
          return;
        }
        for (const childEntry of children) {
          const childPath = join4(current2, childEntry);
          const childRel = prefix === "" ? childEntry : `${prefix}/${childEntry}`;
          const childKind = pathKind(childPath);
          if (childKind === "symlink") {
            layout.push({
              file: `${file.slice(0, -"SKILL.md".length)}${childRel}`,
              message: `skills/${entry}/${childRel} is a symbolic link; supporting resources must be ordinary files in the package`,
              fix: "Replace the symbolic link with the file or directory it points to."
            });
          } else if (childKind === "directory") {
            markSymlinks(childPath, childRel);
          }
        }
      };
      markSymlinks(at2, "");
      continue;
    }
    if (skillKind === "symlink") {
      layout.push({
        file: `${rel}/SKILL.md`,
        message: `${rel}/SKILL.md is a symbolic link; skills must be ordinary files in the package`,
        fix: "Replace the symbolic link with the skill file it points to."
      });
      continue;
    }
    layout.push({
      file: `${rel}/SKILL.md`,
      message: skillKind === "missing" ? `${rel}/SKILL.md is missing; only a visible top-level skills/<id>/SKILL.md is supported` : `${rel}/SKILL.md is not an ordinary file; only a visible top-level skills/<id>/SKILL.md is supported`,
      fix: `Add ${rel}/SKILL.md as an ordinary file, or remove the directory.`
    });
    scanNested(at2, rel);
  }
  for (const [id, files] of candidates) {
    if (files.length < 2) continue;
    layout.push({
      file: files[0] ?? `skills/${id}`,
      message: `duplicate skill id ${JSON.stringify(id)} is discovered from ${files.join(", ")}; stock OpenCode keys skills by id and one would replace the other`,
      fix: `Keep one visible top-level skills/${id}/SKILL.md and turn the other into supporting resources inside it.`
    });
  }
  layout.sort((a, b) => a.file.localeCompare(b.file) || a.message.localeCompare(b.message));
  return { skills, layout };
}
function proseSources(directory, skills) {
  const sources = [];
  const seen = /* @__PURE__ */ new Set();
  const add = (file, path) => {
    if (seen.has(file)) return;
    seen.add(file);
    sources.push({ file, text: readFileSync3(path, "utf8") });
  };
  for (const entry of ["AGENTS.md", "README.md", "SUPPORTED.md"]) {
    const path = join4(directory, entry);
    if (pathKind(path) === "file") add(entry, path);
  }
  const docs = join4(directory, "docs");
  if (pathKind(docs) === "directory") {
    const walk = (at2) => {
      for (const entry of readdirSync(at2).sort()) {
        const path = join4(at2, entry);
        const kind = pathKind(path);
        if (kind === "directory") walk(path);
        else if (kind === "file" && entry.endsWith(".md")) add(relative2(directory, path).split(sep2).join("/"), path);
      }
    };
    walk(docs);
  }
  const addResources = (skillId) => {
    const skillRoot = join4(directory, "skills", skillId);
    const walk = (at2, prefix) => {
      for (const entry of readdirSync(at2).sort()) {
        const path = join4(at2, entry);
        const rel = prefix === "" ? entry : `${prefix}/${entry}`;
        const kind = pathKind(path);
        if (kind === "directory") walk(path, rel);
        else if (kind === "file" && rel !== "SKILL.md") add(`skills/${skillId}/${rel}`, path);
      }
    };
    if (pathKind(skillRoot) === "directory") walk(skillRoot, "");
  };
  for (const skill of skills) {
    if (skill.id === void 0) continue;
    const path = join4(directory, skill.file);
    if (pathKind(path) === "file") add(skill.file, path);
    addResources(skill.id);
  }
  return sources;
}
function pinnedEvidence(directory) {
  try {
    const value = JSON.parse(readFileSync3(join4(directory, "fixtures", "conformance.json"), "utf8"));
    return value.pinned !== null && typeof value.pinned === "object" && !Array.isArray(value.pinned) ? value.pinned : {};
  } catch {
    return {};
  }
}
function loadPluginTelemetryCatalogue(directory, manifest) {
  const findings = [];
  for (const [label, builtin] of [
    ["plugin.*", PLUGIN_CATALOGUE],
    ["account.*", ACCOUNT_CATALOGUE],
    ["core.*", CORE_CATALOGUE]
  ]) {
    const checked = validateBrickCatalogue(builtin);
    if (!checked.ok) {
      findings.push(
        error("T0.telemetry-catalogue", `the contract's ${label} catalogue failed validation: ${checked.problems.map((p) => p.message).join("; ")}`, {
          path: "telemetry/catalogue.json"
        })
      );
    }
  }
  const telemetry = manifest.telemetry;
  if (telemetry === void 0) return { findings };
  const path = telemetry.catalogue;
  const rootReal = realpathSync2(directory);
  const target = resolve2(rootReal, path);
  if (target !== rootReal && !target.startsWith(`${rootReal}${sep2}`)) {
    findings.push(error("T0.telemetry-catalogue", `capabilities.telemetry.catalogue (${path}) escapes the package directory`, { path: "capabilities.telemetry.catalogue" }));
    return { findings };
  }
  if (!existsSync2(target)) {
    findings.push(error("T0.telemetry-catalogue", `capabilities.telemetry.catalogue names ${path}, which does not exist`, { path: "capabilities.telemetry.catalogue", fix: `Write the plugin's brick catalogue at ${path}.` }));
    return { findings };
  }
  const targetReal = realpathSync2(target);
  if (targetReal !== rootReal && !targetReal.startsWith(`${rootReal}${sep2}`)) {
    findings.push(error("T0.telemetry-catalogue", `capabilities.telemetry.catalogue (${path}) resolves outside the package directory`, { path: "capabilities.telemetry.catalogue" }));
    return { findings };
  }
  let bytes;
  try {
    bytes = readFileSync3(targetReal);
  } catch {
    findings.push(error("T0.telemetry-catalogue", `capabilities.telemetry.catalogue (${path}) could not be read`, { path: "capabilities.telemetry.catalogue" }));
    return { findings };
  }
  if (telemetry.sha256 !== void 0) {
    const actualHash = createHash("sha256").update(bytes).digest("hex");
    if (actualHash !== telemetry.sha256) {
      findings.push(
        error("T0.telemetry-catalogue", `${path} has SHA-256 ${actualHash}, which does not match capabilities.telemetry.sha256 (${telemetry.sha256})`, {
          path: "capabilities.telemetry.sha256",
          fix: `Update capabilities.telemetry.sha256 to ${actualHash}.`
        })
      );
    }
  }
  let parsed;
  try {
    parsed = JSON.parse(bytes.toString("utf8"));
  } catch {
    findings.push(error("T0.telemetry-catalogue", `${path} is not valid JSON`, { path }));
    return { findings };
  }
  const validated = validateBrickCatalogue(parsed, { allowPluginNamespace: manifest.plugin.name });
  if (!validated.ok) {
    for (const problem of validated.problems) {
      findings.push(error("T0.telemetry-catalogue", `${path} ${problem.path}: ${problem.message}`, { path, fix: "Fix the brick catalogue to match catalogue.v2.schema.json." }));
    }
    return { findings };
  }
  const doc = parsed;
  const expectedNamespace = `plugin.${manifest.plugin.name}`;
  if (doc.namespace !== expectedNamespace) {
    findings.push(
      error("T0.telemetry-catalogue", `${path} declares namespace "${doc.namespace}", not "${expectedNamespace}" (plugin events must be plugin.${manifest.plugin.name}.<event>@<version>)`, {
        path,
        fix: `Set namespace to "${expectedNamespace}" and prefix every event type with "${expectedNamespace}.".`
      })
    );
    return { findings };
  }
  return { catalogue: doc, findings };
}
function staticFindings(directory, manifest, options = {}) {
  const findings = [];
  const name = manifest.plugin.name;
  const line = options.namespace;
  if (line !== void 0) {
    if (line.length > NAMESPACE_LINE_MAX) {
      findings.push(
        error("T0.namespace-length", `the registered namespace line is ${line.length} characters, over the ${NAMESPACE_LINE_MAX}-character budget`, {
          path: "src/index.ts",
          fix: `Cut the namespace description to ${NAMESPACE_LINE_MAX} characters or fewer.`
        })
      );
    }
    if (/[\r\n]/.test(line)) findings.push(error("T0.namespace-length", "the registered namespace line is more than one line", { path: "src/index.ts", fix: "Write the namespace description as one line." }));
  } else {
    findings.push(warning("T0.namespace-unmeasured", "the registered namespace line was not measured, because no real host run happened", { fix: "Record the namespace text with plugin-kit record, or run plugin-kit check, whose T1 reading measures it live." }));
  }
  const inventory = scanSkills(directory);
  const skills = inventory.skills;
  if (skills.length === 0) {
    findings.push(warning("T0.skills-missing", `${name} ships no skills/<name>/SKILL.md`, { path: "skills", fix: `Add skills/${name}/SKILL.md, with a description of at most ${SKILL_DESCRIPTION_MAX} characters.` }));
  }
  for (const problem of inventory.layout) {
    findings.push(error("T0.skill-layout", problem.message, { path: problem.file, fix: problem.fix }));
  }
  for (const skill of skills) {
    const where = `${skill.name ?? skill.id ?? skill.file} (${skill.file})`;
    if (skill.problem !== void 0) {
      findings.push(
        error("T0.skill-yaml", `${where} ${skill.problem}`, {
          path: skill.file,
          fix: "Write the skill as UTF-8 with valid YAML front matter delimited by --- lines and genuine string name and description fields."
        })
      );
      continue;
    }
    if (skill.description === void 0) {
      findings.push(error("T0.skill-length", `${where} has no description, and a skill's description is what an agent reads first`, { path: skill.file, fix: "Add a description to the SKILL.md front matter." }));
    } else if (skill.description.trim().length === 0) {
      findings.push(
        error("T0.skill-length", `${where} has an empty description, and a skill's description is what an agent reads first`, {
          path: skill.file,
          fix: "Write a non-empty description, including inside a folded or literal block scalar."
        })
      );
    } else if (/[\r\n]/.test(skill.description)) {
      findings.push(
        error("T0.skill-length", `${where}'s description is more than one line, and a skill description must be one line`, {
          path: skill.file,
          fix: "Write the description as a single line or a folded > block scalar."
        })
      );
    } else if (skill.description.length > SKILL_DESCRIPTION_MAX) {
      findings.push(
        error("T0.skill-length", `${where}'s description is ${skill.description.length} characters, over the ${SKILL_DESCRIPTION_MAX}-character budget`, {
          path: skill.file,
          fix: `Cut the description to ${SKILL_DESCRIPTION_MAX} characters or fewer.`
        })
      );
    }
    const nameProblems = [];
    if (skill.name === void 0) {
      nameProblems.push(`declares no name; its front matter name must equal its directory id ${JSON.stringify(skill.id ?? "")}`);
    } else if (skill.name !== skill.id) {
      nameProblems.push(`declares name ${JSON.stringify(skill.name)}, not its directory id ${JSON.stringify(skill.id ?? "")}`);
    }
    const outside = new Set(
      [skill.id, skill.name].filter((value) => value !== void 0).filter((value) => value !== name && !value.startsWith(`${name}-`))
    );
    if (outside.size > 0) {
      nameProblems.push(`${[...outside].map((value) => JSON.stringify(value)).join(" and ")} outside the namespace ${name}: a skill is ${name} or ${name}-<topic>`);
    }
    if (nameProblems.length > 0) {
      findings.push(
        error("T0.skill-name", `${where} ${nameProblems.join("; ")}`, {
          path: skill.file,
          fix: `Give the skill directory and front matter name one of ${name} or ${name}-<topic>, with the front matter name equal to the directory id.`
        })
      );
    }
  }
  const index = manifestReferenceIndex(manifest);
  const seen = /* @__PURE__ */ new Set();
  for (const source of proseSources(directory, skills)) {
    for (const problem of referenceProblems(source.text, index)) {
      if (seen.has(`${source.file}\0${problem.raw}`)) continue;
      seen.add(`${source.file}\0${problem.raw}`);
      findings.push(
        error("T0.tools", `${source.file} names ${problem.raw}, which the manifest does not declare: ${problem.why}`, {
          path: source.file,
          fix: `Name a declared method as tools.${name}.<method>, or declare it in capabilities.methods, actions, sources or guestTools.`
        })
      );
    }
  }
  if (line !== void 0) {
    for (const problem of referenceProblems(line, index)) {
      findings.push(
        error("T0.tools", `the namespace line names ${problem.raw}, which the manifest does not declare: ${problem.why}`, {
          path: "src/index.ts",
          fix: `Name a declared method as tools.${name}.<method>, or declare it in capabilities.methods.`
        })
      );
    }
  }
  const evidence2 = pinnedEvidence(directory);
  for (const [method, item] of Object.entries(manifest.methods)) {
    if (item.pinned !== true) continue;
    const reason = evidence2[method];
    if (typeof reason === "string" && reason.trim() !== "") continue;
    findings.push(
      (options.record === true ? warning : error)("T0.pinned", `${method} is pinned, and nothing declares the session data that shows most sessions call it`, {
        path: "capabilities.methods." + method,
        fix: `Add "pinned": { "${method}": "<the evidence>" } to fixtures/conformance.json, or unpin it.`
      })
    );
  }
  findings.push(...loadPluginTelemetryCatalogue(directory, manifest).findings);
  findings.push(...docsFindings(directory, manifest));
  return findings;
}

// src/internal/conformance/telemetry.ts
import { readFileSync as readFileSync4 } from "node:fs";
import { join as join5 } from "node:path";
function completeBytes(text) {
  const last = text.lastIndexOf("\n");
  return last + 1;
}
function telemetryStart(manifest, dataHome) {
  if (dataHome !== void 0) {
    return { path: join5(dataHome, "opencode", "plugin-data", manifest.plugin.name, "events.jsonl"), from: 0 };
  }
  const path = defaultEventLogPath(manifest.plugin.name);
  try {
    return { path, from: completeBytes(readFileSync4(path, "utf8")) };
  } catch {
    return { path, from: 0 };
  }
}
function appended(path, from) {
  let text;
  try {
    text = readFileSync4(path, "utf8");
  } catch {
    return [];
  }
  return text.slice(from <= text.length ? from : 0).split("\n").filter((line) => line.trim() !== "");
}
function expectedType(manifest, method, ok) {
  const item = manifest.methods[method];
  if (item === void 0) return void 0;
  if (!ok) return "plugin.refused@1";
  if (item.plans === true) return "plugin.plan@1";
  return item.class === "read" && item.commits === void 0 ? "plugin.read@1" : "plugin.commit@1";
}
function methodOf(event) {
  const method = event.data["method"];
  return typeof method === "string" ? method : void 0;
}
function accountOf(event) {
  const account = event.data["account"];
  return typeof account === "string" ? account : void 0;
}
function statusAccounts(answer) {
  if (typeof answer !== "object" || answer === null) return [];
  const accounts = answer.accounts;
  if (!Array.isArray(accounts)) return [];
  return accounts.flatMap((entry) => {
    if (typeof entry !== "object" || entry === null) return [];
    const alias = entry.alias;
    const state = entry.state;
    if (typeof alias !== "string" || !isAlias(alias)) return [];
    return state === "ready" || state === "needs_sign_in" ? [{ alias, state }] : [];
  });
}
function coverageFindings(manifest, run, events) {
  const found = /* @__PURE__ */ new Set();
  for (const event of events) {
    const method = methodOf(event);
    if (method !== void 0) found.add(`${method}:${event.type}`);
  }
  const findings = [];
  const judged = /* @__PURE__ */ new Set();
  for (const call of run.calls) {
    const type = expectedType(manifest, call.method, call.ok);
    if (type === void 0) continue;
    const key = `${call.method}:${type}`;
    if (judged.has(key)) continue;
    judged.add(key);
    if (found.has(key)) continue;
    const outcome = call.ok ? "returned" : "was refused";
    findings.push(
      error("T1.telemetry", `the run called ${call.method}, which ${outcome}, and the log holds no ${type} event for it`, {
        path: `capabilities.methods.${call.method}`,
        fix: "Let register write every call's event, and give the plugin a writable event spool."
      })
    );
  }
  return findings;
}
function expectedAgentOf(principal) {
  const explicit = principal.agent?.id?.trim();
  if (explicit !== void 0 && explicit !== "") return explicit;
  if (principal.actor.kind === "agent" && principal.actor.id.trim() !== "") return principal.actor.id.trim();
  return null;
}
function expectedOnBehalfOfOf(principal) {
  if (principal.onBehalfOf === null || principal.onBehalfOf === void 0) return null;
  const id = principal.onBehalfOf.id.trim();
  return id === "" ? null : { kind: "person", id };
}
function principalEventFindings(events, principal) {
  if (principal === void 0) return [];
  const findings = [];
  const expectedAgent = expectedAgentOf(principal);
  const expectedProject = principal.project === null || principal.project === void 0 ? null : principal.project.trim() || null;
  const expectedRole = principal.projectRole ?? null;
  const callTypes = /* @__PURE__ */ new Set(["plugin.read@1", "plugin.plan@1", "plugin.commit@1", "plugin.refused@1"]);
  for (const event of events) {
    if (!callTypes.has(event.type)) continue;
    const method = typeof event.data["method"] === "string" ? event.data["method"] : "(unknown)";
    const agent = typeof event.data["agent_id"] === "string" ? event.data["agent_id"] : null;
    if (agent !== expectedAgent) {
      findings.push(
        error("T1.telemetry", `${event.type} for ${method} carries agent_id ${JSON.stringify(agent)}, and the host-asserted principal gives ${JSON.stringify(expectedAgent)}`, {
          path: "telemetry",
          fix: "Derive plugin event agent_id strictly from the host-asserted principal; never let a plugin set it."
        })
      );
    }
    const project = typeof event.data["project_id"] === "string" ? event.data["project_id"] : null;
    if (project !== expectedProject) {
      findings.push(
        error("T1.telemetry", `${event.type} for ${method} carries project_id ${JSON.stringify(project)}, and the host-asserted principal gives ${JSON.stringify(expectedProject)}`, {
          path: "telemetry",
          fix: "Derive plugin event project_id strictly from the host-asserted principal; never let a plugin set it."
        })
      );
    }
    const role = typeof event.data["project_role"] === "string" ? event.data["project_role"] : null;
    if (role !== expectedRole) {
      findings.push(
        error("T1.telemetry", `${event.type} for ${method} carries project_role ${JSON.stringify(role)}, and the host-asserted principal gives ${JSON.stringify(expectedRole)}`, {
          path: "telemetry",
          fix: "Derive plugin event project_role strictly from the host-asserted principal; never let a plugin set it."
        })
      );
    }
  }
  return findings;
}
function expectedPayerOf(principal) {
  if (principal.onBehalfOf !== null && principal.onBehalfOf !== void 0 && principal.onBehalfOf.id.trim() !== "") return principal.onBehalfOf.id.trim();
  if (principal.actor.kind === "person" && principal.actor.id.trim() !== "") return principal.actor.id.trim();
  return principal.owner?.id?.trim() ?? null;
}
function costLineFindings(events, principal) {
  if (principal === void 0) return [];
  const findings = [];
  const expectedPayer = expectedPayerOf(principal);
  const expectedAgent = expectedAgentOf(principal);
  const expectedOrg = principal.org ?? (principal.owner?.kind === "org" ? principal.owner.id : null);
  const expectedSession = principal.session === null || principal.session === void 0 ? null : principal.session.trim() || null;
  for (const event of events) {
    if (event.type !== "cost.line@2") continue;
    const payer = typeof event.data["payer"] === "string" ? event.data["payer"] : null;
    if (payer !== expectedPayer) {
      findings.push(
        error("T1.telemetry", `cost.line@2 payer ${JSON.stringify(payer)} does not match the host-asserted principal payer ${JSON.stringify(expectedPayer)}`, {
          path: "telemetry",
          fix: "Derive cost.line@2 payer strictly from the host-asserted principal (asker on_behalf_of, person actor or owner); never accept a handler-supplied payer."
        })
      );
    }
    const agent = typeof event.data["agent"] === "string" ? event.data["agent"] : null;
    if (expectedAgent !== null && agent !== expectedAgent) {
      findings.push(
        error("T1.telemetry", `cost.line@2 agent ${JSON.stringify(agent)} does not match the host-asserted principal agent ${JSON.stringify(expectedAgent)}`, {
          path: "telemetry",
          fix: "Derive cost.line@2 agent (and session) strictly from the host-asserted principal; never accept a handler-supplied agent."
        })
      );
    }
    const org = typeof event.data["org"] === "string" ? event.data["org"] : null;
    if (org !== expectedOrg) {
      findings.push(
        error("T1.telemetry", `cost.line@2 org ${JSON.stringify(org)} does not match the host-asserted principal org ${JSON.stringify(expectedOrg)}`, {
          path: "telemetry",
          fix: "Derive cost.line@2 org strictly from the host-asserted principal."
        })
      );
    }
    if (expectedSession !== null) {
      const session = typeof event.data["session"] === "string" ? event.data["session"] : null;
      if (session !== expectedSession) {
        findings.push(
          error("T1.telemetry", `cost.line@2 session ${JSON.stringify(session)} does not match the host-asserted principal session ${JSON.stringify(expectedSession)}`, {
            path: "telemetry",
            fix: "Derive cost.line@2 session strictly from the host-asserted principal."
          })
        );
      }
    }
  }
  return findings;
}
function principalTelemetryFindings(manifest, events, principal) {
  return [...auditCoverageFindings(manifest, events, principal), ...principalEventFindings(events, principal), ...costLineFindings(events, principal)];
}
function auditCoverageFindings(manifest, events, principal) {
  const findings = [];
  const audits = [];
  const chains = /* @__PURE__ */ new Map();
  for (const event of events) {
    if (event.type !== "audit.record@1") continue;
    const row = event.data;
    audits.push(row);
    const list3 = chains.get(row.chain) ?? [];
    list3.push(row);
    chains.set(row.chain, list3);
    if (principal !== void 0) {
      if (row.actor.kind !== principal.actor.kind || row.actor.id !== principal.actor.id.trim()) {
        findings.push(
          error("T1.telemetry", `audit.record@1 actor (${row.actor.kind}:${row.actor.id}) does not match the host-asserted principal (${principal.actor.kind}:${principal.actor.id})`, {
            path: "telemetry",
            fix: "Derive audit.record@1 actor strictly from the host-asserted principal on register; never let a plugin set its own actor."
          })
        );
      }
      const expectedObo = expectedOnBehalfOfOf(principal);
      const actualKind = row.on_behalf_of?.kind ?? null;
      const actualId = row.on_behalf_of?.id ?? null;
      if (actualKind !== (expectedObo?.kind ?? null) || actualId !== (expectedObo?.id ?? null)) {
        findings.push(
          error("T1.telemetry", `audit.record@1 on_behalf_of does not match the host-asserted principal`, {
            path: "telemetry",
            fix: "Derive audit.record@1 on_behalf_of strictly from the host-asserted principal; never set payer or on_behalf_of from plugin wiring."
          })
        );
      }
      const expectedAgent = expectedAgentOf(principal);
      const actualAgent = row.agent_id ?? null;
      if (actualAgent !== expectedAgent) {
        findings.push(
          error("T1.telemetry", `audit.record@1 agent_id ${JSON.stringify(actualAgent)} does not match the host-asserted principal agent ${JSON.stringify(expectedAgent)}`, {
            path: "telemetry",
            fix: "Derive audit.record@1 agent_id strictly from the host-asserted principal; never let a plugin set its own agent."
          })
        );
      }
      const expectedProject = principal.project === null || principal.project === void 0 ? null : principal.project.trim() || null;
      const actualProject = row.project_id ?? null;
      if (actualProject !== expectedProject) {
        findings.push(
          error("T1.telemetry", `audit.record@1 project_id ${JSON.stringify(actualProject)} does not match the host-asserted principal project ${JSON.stringify(expectedProject)}`, {
            path: "telemetry",
            fix: "Derive audit.record@1 project_id strictly from the host-asserted principal; never let a plugin set its own project."
          })
        );
      }
      const expectedRole = principal.projectRole ?? null;
      const actualRole = row.project_role ?? null;
      if (actualRole !== expectedRole) {
        findings.push(
          error("T1.telemetry", `audit.record@1 project_role ${JSON.stringify(actualRole)} does not match the host-asserted principal role ${JSON.stringify(expectedRole)}`, {
            path: "telemetry",
            fix: "Derive audit.record@1 project_role strictly from the host-asserted principal; never let a plugin set its own project role."
          })
        );
      }
      const expectedGrants = principal.grants !== null && principal.grants !== void 0 && principal.grants.length > 0 ? principal.grants.map((grant) => ({ grant_id: grant.grantId, grant_rev: grant.grantRev })) : principal.grantId !== null && principal.grantId !== void 0 ? [{ grant_id: principal.grantId, grant_rev: principal.grantRev ?? 0 }] : null;
      const actualGrants = row.grants === null || row.grants === void 0 ? null : row.grants.map((grant) => ({ grant_id: grant.grant_id, grant_rev: grant.grant_rev }));
      if (canonicalJson2(actualGrants) !== canonicalJson2(expectedGrants)) {
        findings.push(
          error("T1.telemetry", `audit.record@1 grants do not match the host-asserted principal grant bindings`, {
            path: "telemetry",
            fix: "Derive audit.record@1 grant bindings strictly from the host-asserted principal; never let a plugin set grants."
          })
        );
      }
      const expectedClaimsVersion = principal.claimsVersion ?? null;
      if ((row.claims_version ?? null) !== expectedClaimsVersion) {
        findings.push(
          error("T1.telemetry", `audit.record@1 claims_version ${JSON.stringify(row.claims_version ?? null)} does not match the host-asserted principal ${JSON.stringify(expectedClaimsVersion)}`, {
            path: "telemetry",
            fix: "Derive audit.record@1 claims_version strictly from the host-asserted principal."
          })
        );
      }
      if (principal.session !== null && principal.session !== void 0 && principal.session.trim() !== "") {
        if ((row.session_id ?? null) !== principal.session.trim()) {
          findings.push(
            error("T1.telemetry", `audit.record@1 session_id ${JSON.stringify(row.session_id ?? null)} does not match the host-asserted principal session ${JSON.stringify(principal.session.trim())}`, {
              path: "telemetry",
              fix: "Derive audit.record@1 session_id strictly from the host-asserted principal when it supplies one."
            })
          );
        }
      }
      const expectedTurn = principal.turn === null || principal.turn === void 0 ? null : principal.turn.trim() || null;
      if ((row.turn_id ?? null) !== expectedTurn) {
        findings.push(
          error("T1.telemetry", `audit.record@1 turn_id ${JSON.stringify(row.turn_id ?? null)} does not match the host-asserted principal turn ${JSON.stringify(expectedTurn)}`, {
            path: "telemetry",
            fix: "Derive audit.record@1 turn_id strictly from the host-asserted principal."
          })
        );
      }
      const expectedAsk = principal.ask === null || principal.ask === void 0 ? null : principal.ask.trim() || null;
      if ((row.ask_id ?? null) !== expectedAsk) {
        findings.push(
          error("T1.telemetry", `audit.record@1 ask_id ${JSON.stringify(row.ask_id ?? null)} does not match the host-asserted principal ask ${JSON.stringify(expectedAsk)}`, {
            path: "telemetry",
            fix: "Derive audit.record@1 ask_id strictly from the host-asserted principal."
          })
        );
      }
    }
  }
  for (const [chain, rows] of chains) {
    const verified = verifyAuditChain(rows);
    if (!verified.ok) {
      findings.push(
        error("T1.telemetry", `audit chain "${chain}" failed verification at ${verified.field}: ${verified.message}`, {
          path: "telemetry",
          fix: "Write audit.record@1 entries through register / EventLog.appendAudit so prev_hash and seq stay chained."
        })
      );
    }
  }
  const auditedActions = new Set(audits.map((row) => `${row.action}:${row.outcome}`));
  for (const event of events) {
    if (event.type !== "plugin.commit@1" && event.type !== "plugin.refused@1") continue;
    const method = methodOf(event);
    if (method === void 0) continue;
    const action = `plugin.${manifest.plugin.name}.${method}`;
    if (event.type === "plugin.commit@1") {
      if (!auditedActions.has(`${action}:allowed`)) {
        findings.push(
          error("T1.telemetry", `the run committed ${method} (${event.type}) without a chained audit.record@1`, {
            path: `capabilities.methods.${method}`,
            fix: "Let register write a chained audit.record@1 for every act."
          })
        );
      }
    } else if (!auditedActions.has(`${action}:denied`) && !auditedActions.has(`${action}:failed`)) {
      findings.push(
        error("T1.telemetry", `the run refused ${method} (${event.type}) without a chained audit.record@1`, {
          path: `capabilities.methods.${method}`,
          fix: "Let register write a chained audit.record@1 for every refusal."
        })
      );
    }
  }
  return findings;
}
function accountFindings2(manifest, status, events) {
  if (manifest.accounts === void 0) return [];
  const findings = [];
  for (const account of statusAccounts(status)) {
    const types2 = new Set(events.filter((event) => accountOf(event) === account.alias).map((event) => event.type));
    if (account.state === "ready" && !types2.has("account.signed_in@1")) {
      findings.push(
        error("T1.telemetry", `the status says ${account.alias} is ready, and the run wrote no account.signed_in@1 event for it`, {
          path: "capabilities.accounts",
          fix: "Give the status list to createAccountTelemetry(...).record, so an account that becomes ready writes its sign-in event."
        })
      );
    }
    if (account.state === "needs_sign_in" && !types2.has("account.signed_out@1") && !types2.has("account.needs_sign_in@1")) {
      findings.push(
        error("T1.telemetry", `the status says ${account.alias} needs sign-in, and the run wrote no account.signed_out@1 or account.needs_sign_in@1 event for it`, {
          path: "capabilities.accounts",
          fix: "Give the status list to createAccountTelemetry(...).record, so a changed account writes its event."
        })
      );
    }
  }
  return findings;
}
function readSpoolEvents(start, catalogues) {
  const findings = [];
  const events = [];
  for (const line of appended(start.path, start.from)) {
    let value;
    try {
      value = JSON.parse(line);
    } catch {
      findings.push(
        error("T1.telemetry", "the event log holds a line written during the run that is not JSON", {
          path: start.path,
          fix: "Write events through createEventLog, which validates and screens each event before it appends."
        })
      );
      continue;
    }
    const checked = validateEvent(value, catalogues);
    if (!checked.ok) {
      findings.push(
        error("T1.telemetry", `the log holds an event written during the run that does not validate: ${checked.problems.join("; ")}`, {
          path: start.path,
          fix: "Emit every event through createEvent, which takes its fields from the catalogue, and write it through createEventLog."
        })
      );
      continue;
    }
    if (!isTraceparent(checked.value.traceparent)) {
      findings.push(
        error("T1.telemetry", `${checked.value.type} is missing a valid W3C traceparent`, {
          path: start.path,
          fix: "Include a valid W3C traceparent on every spooled CloudEvents record."
        })
      );
    }
    events.push(checked.value);
  }
  return { events, findings };
}
async function telemetryFindings(manifest, run, start, directory) {
  const status = await run.call("status", {});
  const findings = [];
  const catalogues = [...CONTRACT_CATALOGUES];
  if (directory !== void 0) {
    const pluginCat = loadPluginTelemetryCatalogue(directory, manifest);
    findings.push(...pluginCat.findings);
    if (pluginCat.catalogue !== void 0) catalogues.push(pluginCat.catalogue);
  }
  const read = readSpoolEvents(start, catalogues);
  findings.push(...read.findings);
  const events = read.events;
  findings.push(...coverageFindings(manifest, run, events));
  findings.push(...principalTelemetryFindings(manifest, events, run.principal));
  findings.push(...accountFindings2(manifest, status.ok ? status.output : void 0, events));
  return findings;
}

// src/internal/conformance/principals.ts
var plain3 = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
async function principalCaseFindings(directory, manifest, host, pluginOptions, cases, fixture, pluginEntryPath) {
  const findings = [];
  const catalogues = [...CONTRACT_CATALOGUES];
  const pluginCatalogue = loadPluginTelemetryCatalogue(directory, manifest);
  if (pluginCatalogue.catalogue !== void 0) catalogues.push(pluginCatalogue.catalogue);
  const nonRead = Object.entries(manifest.methods).find(([method, item]) => (item.class !== "read" || item.commits !== void 0 || item.effect === "ask") && !method.startsWith("mcp:"));
  for (const [index, entry] of cases.entries()) {
    const label = entry.label ?? `principal case ${index + 1}`;
    if (!plain3(entry.principal) || !plain3(entry.principal.actor) || typeof entry.principal.actor.kind !== "string" || typeof entry.principal.actor.id !== "string") {
      findings.push(error("T1.principal-claims", `${label} records no well-formed host principal`, { path: "fixtures/conformance.json" }));
      continue;
    }
    const principal = entry.principal;
    const run = await createHost({
      directory,
      ...pluginEntryPath === void 0 ? {} : { entry: pluginEntryPath },
      version: host,
      pluginId: manifest.plugin.name,
      manifest,
      ...fixture === void 0 ? {} : { fixture },
      options: pluginOptions,
      principal
    });
    try {
      const start = telemetryStart(manifest, run.dataHome);
      if (run.refusal !== void 0 || run.failure !== void 0) {
        findings.push(
          error("T1.principal-claims", `${label} could not load the plugin under that host principal: ${(run.refusal ?? run.failure ?? "").slice(0, 160)}`, {
            path: "fixtures/conformance.json"
          })
        );
        continue;
      }
      await run.call("status", {});
      if (nonRead !== void 0) {
        await run.call(nonRead[0], nonRead[1].commits === void 0 ? {} : { planId: "missing" }, { rules: [{ action: "*", resource: "*", effect: "allow" }], askProbe: "refusal" });
      }
      const read = readSpoolEvents(start, catalogues);
      findings.push(...read.findings.map((finding2) => ({ ...finding2, id: finding2.id === "T1.telemetry" ? "T1.principal-claims" : finding2.id })));
      const events = read.events;
      if (nonRead !== void 0 && !events.some((event) => event.type === "audit.record@1")) {
        findings.push(
          error("T1.principal-claims", `${label} made a non-read call under the recorded principal and the spool holds no audit.record@1`, {
            path: "fixtures/conformance.json",
            fix: "Let register write a chained audit.record@1 for every act and refusal under every host principal."
          })
        );
      }
      for (const finding2 of principalTelemetryFindings(manifest, events, principal)) {
        findings.push({ ...finding2, id: "T1.principal-claims" });
      }
    } finally {
      await run.close();
    }
  }
  return findings;
}

// src/internal/conformance/synthetic-checks.ts
var plain4 = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
var ALLOW_ALL = [{ action: "*", resource: "*", effect: "allow" }];
var askRules = (action) => [{ action, resource: "*", effect: "ask" }];
function sameJson(left, right) {
  try {
    return canonicalJson(left) === canonicalJson(right);
  } catch {
    return false;
  }
}
function failureOf(answer) {
  if (answer.ok) return "answered without a refusal";
  const message = answer.message ?? "";
  return `${answer.code}${message === "" ? "" : `: ${message.slice(0, 180)}`}`;
}
function planIdOf(answer) {
  if (!answer.ok || !plain4(answer.output)) return void 0;
  const planId = answer.output["planId"];
  return typeof planId === "string" && planId !== "" && planId.trim() === planId ? planId : void 0;
}
function providerDependency(manifest) {
  if (manifest.egress !== void 0) return `egress hosts ${manifest.egress.hosts.join(", ")}`;
  const mutatingMcp = Object.entries(manifest.methods).filter(([method, item]) => method.startsWith("mcp:") && isMutatingMethod(item)).map(([method]) => method);
  if (mutatingMcp.length > 0) return `mutating MCP classifications ${mutatingMcp.join(", ")}`;
  return void 0;
}
function missingSyntheticFixtureFinding(manifest, dependency) {
  return warning(
    "T1.synthetic-fixture",
    `${manifest.plugin.name} declares a provider dependency (${dependency}) and no trusted synthetic provider fixture was supplied; plugin-kit never imports a fixture path, and empty aliases/options cannot fake provider state, planning, account probes or effects`,
    {
      path: "capabilities",
      fix: `From the plugin's own programmatic test call runConformance(dir, { fixture: syntheticProviderFixture({ ... }) }) or t1(dir, "2.6.7", { fixture }); supply simulated provider state, inputs, accounts/profiles, synthetic credentials, fake asks, expected operation/account/target effects and state transitions.`
    }
  );
}
function syntheticFixtureProblem(manifest, fixture) {
  if (fixture === void 0) return void 0;
  if (!isTrustedSyntheticFixture(fixture)) {
    return error("T1.synthetic-fixture", "the synthetic provider fixture is a plain value, not a trusted syntheticProviderFixture(...) value", {
      path: "fixtures/conformance.json",
      fix: "Create it with syntheticProviderFixture({ ... }) from the conformance module in the plugin's own test; fixture files and copied objects are refused."
    });
  }
  const spec = syntheticFixtureSpec(fixture);
  if (spec === void 0) return error("T1.synthetic-fixture", "the synthetic provider fixture could not be trusted", { path: "fixtures/conformance.json" });
  if (spec.plugin !== manifest.plugin.name) {
    return error("T1.synthetic-fixture", `the synthetic provider fixture was built for ${spec.plugin}, not ${manifest.plugin.name}`, {
      path: "capabilities.plugin.name",
      fix: "Pass plugin: capabilities.plugin.name to syntheticProviderFixture."
    });
  }
  return void 0;
}
function requireField(schema) {
  if (!plain4(schema)) return false;
  return Array.isArray(schema["required"]) && schema["required"].length > 0;
}
function probeInput(manifest, method, inputs, alias, requireExplicit) {
  const item = manifest.methods[method];
  if (item === void 0) return { ok: false, reason: `capabilities.methods does not declare ${method}` };
  const raw = inputs[method];
  if (raw === void 0) {
    if (requireExplicit) return { ok: false, reason: `the synthetic provider fixture supplies no inputs.${method}` };
    if (requireField(item.input)) return { ok: false, reason: `no input fixture was recorded for ${method}, whose schema requires fields` };
    return { ok: true, input: {} };
  }
  if (!plain4(raw)) return { ok: false, reason: `inputs.${method} must be an object` };
  const input = structuredClone(raw);
  if (item.accounts === "optional" && alias !== void 0 && input["account"] === void 0) input["account"] = alias;
  return { ok: true, input };
}
function fixtureContext(fixture, aliases) {
  const spec = syntheticFixtureSpec(fixture);
  if (spec === void 0) throw new Error("the synthetic provider fixture is not trusted");
  const accounts = spec.accounts ?? [];
  const declaredAliases = aliases.length > 0 ? aliases : accounts.map((account) => account.alias);
  return {
    fixture,
    spec,
    inputs: spec.inputs ?? {},
    accounts,
    aliases: declaredAliases,
    firstAlias: declaredAliases[0]
  };
}
function missingAdapterInput(name, method, reason) {
  return error("T1.synthetic-fixture", `${name} cannot prove ${method}: ${reason}`, {
    path: "conformance",
    fix: `Add inputs.${method} (a valid input object) to syntheticProviderFixture.`
  });
}
function missingExpectation(name, method, where) {
  return error("T1.synthetic-fixture", `${name} ${where} ${method} has no expectedEffects.${method} { operation, account, target, state } in the trusted fixture; a counter without an exact expectation is not proof`, {
    path: `capabilities.methods.${method}`,
    fix: `Add expectedEffects.${method}: { operation, account, target, state: { path, identity?, before?, after? } } to syntheticProviderFixture, matching one independent target-bearing state transition.`
  });
}
function expectedOf(context, method) {
  return context.spec.expectedEffects?.[method];
}
function effectSlice(run, from) {
  return (run.synthetic?.effects ?? []).slice(from);
}
function effectProblem(delta, expected) {
  if (expected === void 0) return "no expected operation/account/target was declared for this mutation";
  if (delta.length !== 1) return `recorded ${delta.length} provider effects, not exactly one`;
  const actual = delta[0];
  const diffs = [];
  if (actual.operation !== expected.operation) diffs.push(`operation ${JSON.stringify(actual.operation)} != ${JSON.stringify(expected.operation)}`);
  if (actual.account !== expected.account) diffs.push(`account ${JSON.stringify(actual.account)} != ${JSON.stringify(expected.account)}`);
  if (actual.target !== expected.target) diffs.push(`target ${JSON.stringify(actual.target)} != ${JSON.stringify(expected.target)}`);
  return diffs.length === 0 ? void 0 : `recorded effect ${actual.operation}/${actual.account}/${actual.target} does not match expected ${expected.operation}/${expected.account}/${expected.target} (${diffs.join("; ")})`;
}
function sameStateValue(left, right) {
  if (left === void 0 || right === void 0) return left === right;
  return canonicalJson(left) === canonicalJson(right);
}
function stateAtPath(root, path) {
  let current2 = root;
  for (const segment of path) {
    if (!plain4(current2) || !Object.prototype.hasOwnProperty.call(current2, segment)) return { present: false, value: void 0 };
    current2 = current2[segment];
  }
  return { present: true, value: current2 };
}
function withoutStatePath(state, path) {
  if (path.length === 0) return null;
  if (!plain4(state)) return state;
  const head = path[0];
  const rest = path.slice(1);
  if (!Object.prototype.hasOwnProperty.call(state, head)) return state;
  if (rest.length === 0) {
    const copy = { ...state };
    delete copy[head];
    return copy;
  }
  return { ...state, [head]: withoutStatePath(state[head], rest) };
}
function matchesIdentity(entity, identity) {
  if (!plain4(entity)) return false;
  return Object.entries(identity).every(([key, expected]) => Object.prototype.hasOwnProperty.call(entity, key) && sameStateValue(entity[key], expected));
}
function locateIdentity(root, path, identity) {
  const at2 = stateAtPath(root, path);
  if (!at2.present) return { shape: "missing", matches: [], remainder: void 0 };
  const container = at2.value;
  if (Array.isArray(container)) {
    const matches = [];
    const remainder = [];
    for (const item of container) {
      if (matchesIdentity(item, identity)) matches.push(item);
      else remainder.push(item);
    }
    return { shape: "array", matches, remainder };
  }
  if (plain4(container)) {
    if (matchesIdentity(container, identity)) return { shape: "direct", matches: [container], remainder: null };
    const matches = [];
    const remainder = {};
    for (const [key, item] of Object.entries(container)) {
      if (matchesIdentity(item, identity)) matches.push(item);
      else remainder[key] = item;
    }
    return { shape: "object", matches, remainder };
  }
  return { shape: "other", matches: [], remainder: container };
}
function identitySideProblem(label, location, present, expected, path, identity) {
  const where = `${label} state at ${JSON.stringify(path)}`;
  if (!present) {
    return location.matches.length === 0 ? void 0 : `${where} has ${location.matches.length} target entity match(es), expected absent (${JSON.stringify(identity)})`;
  }
  if (location.matches.length !== 1) {
    return `${where} has ${location.matches.length} target entity matches for ${JSON.stringify(identity)}, expected exactly one`;
  }
  if (!sameStateValue(location.matches[0], expected)) {
    return `${where} target entity ${JSON.stringify(location.matches[0])} does not match expected ${label} ${JSON.stringify(expected)}`;
  }
  return void 0;
}
function stateTransitionProblem(before, after, expected) {
  if (sameStateValue(before, after)) return "left the independent synthetic provider state unchanged; a no-op, property reorder or restored value is not proof";
  if (expected === void 0) return "changed synthetic provider state without a declared expected state transition";
  const transition = expected.state;
  if (transition === void 0) return "changed synthetic provider state without a declared expected state transition";
  if (!sameStateValue(withoutStatePath(before, transition.path), withoutStatePath(after, transition.path))) {
    return `changed provider state outside the declared target path ${JSON.stringify(transition.path)}; unrelated state is not proof`;
  }
  const hasBefore = Object.prototype.hasOwnProperty.call(transition, "before");
  const hasAfter = Object.prototype.hasOwnProperty.call(transition, "after");
  if (transition.identity === void 0) {
    const beforeAt = stateAtPath(before, transition.path);
    const afterAt = stateAtPath(after, transition.path);
    const expectedBefore = hasBefore ? { present: true, value: transition.before } : { present: false, value: void 0 };
    const expectedAfter = hasAfter ? { present: true, value: transition.after } : { present: false, value: void 0 };
    if (beforeAt.present !== expectedBefore.present || !sameStateValue(beforeAt.value, expectedBefore.value)) {
      return `before state at ${JSON.stringify(transition.path)} was ${beforeAt.present ? JSON.stringify(beforeAt.value) : "absent"}, expected ${expectedBefore.present ? JSON.stringify(expectedBefore.value) : "absent"}`;
    }
    if (afterAt.present !== expectedAfter.present || !sameStateValue(afterAt.value, expectedAfter.value)) {
      return `after state at ${JSON.stringify(transition.path)} was ${afterAt.present ? JSON.stringify(afterAt.value) : "absent"}, expected ${expectedAfter.present ? JSON.stringify(expectedAfter.value) : "absent"}`;
    }
    return void 0;
  }
  const beforeLocation = locateIdentity(before, transition.path, transition.identity);
  const afterLocation = locateIdentity(after, transition.path, transition.identity);
  if (beforeLocation.shape === "missing" || afterLocation.shape === "missing") {
    return `target-bearing path ${JSON.stringify(transition.path)} is missing in ${beforeLocation.shape === "missing" ? "before" : "after"} state`;
  }
  if (beforeLocation.shape !== afterLocation.shape || !sameStateValue(beforeLocation.remainder, afterLocation.remainder)) {
    return `changed unrelated entries in target-bearing collection ${JSON.stringify(transition.path)}`;
  }
  return identitySideProblem("before", beforeLocation, hasBefore, transition.before, transition.path, transition.identity) ?? identitySideProblem("after", afterLocation, hasAfter, transition.after, transition.path, transition.identity);
}
async function syntheticEffectFindings(manifest, run, fixture, aliases) {
  const findings = [];
  const checks = /* @__PURE__ */ new Set();
  const synthetic = run.synthetic;
  if (synthetic === void 0) return { findings, checks: [] };
  const name = manifest.plugin.name;
  const context = fixtureContext(fixture, aliases);
  const { inputs, firstAlias } = context;
  const effects = () => synthetic.effects.length;
  const requests = () => synthetic.requests.length;
  const state = () => synthetic.stateSnapshot();
  const prompts = () => run.promptedAsks.length;
  const hasPrompt = (from, action, decision) => run.promptedAsks.slice(from).some((entry) => entry.action === action && entry.decision === decision);
  if (context.spec.uncertain !== void 0) {
    const item = manifest.methods[context.spec.uncertain.method];
    if (item === void 0 || context.spec.uncertain.method.startsWith("mcp:") || !(isMutatingMethod(item) || item.effect === "ask")) {
      findings.push(
        error("T1.effect-uncertain", `the fixture names uncertain.method ${JSON.stringify(context.spec.uncertain.method)}, which is not a declared mutation method`, {
          path: "conformance",
          fix: "Remove uncertain or set it to a commit or mutating method the provider fixture simulates; every mutation's uncertain path is measured regardless."
        })
      );
    }
  }
  const measuredPlan = async (planMethod, input, label, planItemEffectAsk) => {
    checks.add("T1.effect-plan");
    const effectsBefore = effects();
    const stateBefore = state();
    const promptMark = prompts();
    const planned = await run.invokeTool(`${name}.${planMethod}`, input, { rules: ALLOW_ALL, codemode: true, askProbe: "approval" });
    const delta = effectSlice(run, effectsBefore);
    const planId = planIdOf(planned);
    if (planId === void 0) {
      findings.push(
        error("T1.effect-plan", `${planMethod} (${label}) did not answer a non-empty planId (${failureOf(planned)})`, {
          path: `capabilities.methods.${planMethod}`,
          fix: "Make the planning method answer { method, ... } using the synthetic provider state and adapter input."
        })
      );
    }
    if (delta.length !== 0 || state() !== stateBefore) {
      findings.push(
        error("T1.effect-plan", `${planMethod} (${label}) changed provider state or failed to restore it (${delta.length} effects); every plan invocation, including repeats, writes nothing`, {
          path: `capabilities.methods.${planMethod}`,
          fix: "Plan only: compute the preview without calling a mutating provider operation and record no effect or state transition."
        })
      );
    }
    if (planItemEffectAsk && !hasPrompt(promptMark, `${name}.${planMethod}`, "approve")) {
      findings.push(
        error("T1.effect-plan", `${planMethod} has effect: ask and planning did not prompt for confirmation`, {
          path: `capabilities.methods.${planMethod}`,
          fix: "Ask before running an effect: ask method, even when its class is read."
        })
      );
    }
    return planId;
  };
  const proveUncertain = async (method, runUncertain, expected, replay) => {
    checks.add("T1.effect-uncertain");
    synthetic.clearUncertain();
    await synthetic.resetState();
    synthetic.armUncertain(method);
    const effectsBefore = effects();
    const stateBefore = state();
    const stateBeforeValue = JSON.parse(stateBefore);
    const answer = await runUncertain();
    synthetic.clearUncertain();
    const delta = effectSlice(run, effectsBefore);
    const transition = stateTransitionProblem(stateBeforeValue, JSON.parse(state()), expected);
    if (answer.ok) {
      findings.push(
        error("T1.effect-uncertain", `${method} answered success after its synthetic provider failed after applying an effect; an uncertain provider outcome must fail closed`, {
          path: `capabilities.methods.${method}`,
          fix: "Map a provider failure after the effect to UNAVAILABLE and never swallow it or report success."
        })
      );
    } else if (answer.code !== "UNAVAILABLE") {
      findings.push(
        error("T1.effect-uncertain", `${method} answered ${answer.code} for an uncertain provider failure, not UNAVAILABLE`, {
          path: `capabilities.methods.${method}`,
          fix: "Report an uncertain provider failure as UNAVAILABLE so the person checks state before retrying."
        })
      );
    }
    const mismatch = effectProblem(delta, expected);
    if (mismatch !== void 0) {
      findings.push(
        error("T1.effect-uncertain", `${method} uncertain path: ${mismatch}`, {
          path: `capabilities.methods.${method}`,
          fix: "Have the provider mutation change simulated state and record one exact expected operation/account/target before the uncertain fault; never retry automatically."
        })
      );
    }
    if (transition !== void 0) {
      findings.push(
        error("T1.effect-uncertain", `${method} uncertain path: ${transition}`, {
          path: `capabilities.methods.${method}`,
          fix: "Mutate context.state so the changed region is bound to the expected target before calling context.recordEffect; restore it only on paths that must leave state unchanged."
        })
      );
    }
    if (replay !== void 0) {
      const effectsReplay = effects();
      const stateReplay = state();
      const callsReplay = synthetic.mcpCalls.length;
      const replayAnswer = await replay();
      const newEffects = effects() - effectsReplay;
      const newCalls = synthetic.mcpCalls.length - callsReplay;
      if (replayAnswer.ok) {
        findings.push(
          error("T1.effect-uncertain", `${method} replayed the uncertain planId successfully instead of refusing it`, {
            path: `capabilities.methods.${method}`,
            fix: "An uncertain commit consumes its planId; a replay must fail with PLAN_USED and never re-execute."
          })
        );
      } else if (replayAnswer.code !== "PLAN_USED") {
        findings.push(
          error("T1.effect-uncertain", `${method} replayed the uncertain planId with ${replayAnswer.code}, not PLAN_USED`, {
            path: `capabilities.methods.${method}`,
            fix: "Keep the reserved/used planId consumed when the handler started, even if its provider call failed uncertainly."
          })
        );
      }
      if (newEffects !== 0 || newCalls !== 0 || state() !== stateReplay) {
        findings.push(
          error("T1.effect-uncertain", `${method} replayed the uncertain planId and changed provider state (${newEffects} effects, ${newCalls} MCP calls)`, {
            path: `capabilities.methods.${method}`,
            fix: "Never re-execute a handler or provider effect on replay of an uncertain planId."
          })
        );
      }
    }
  };
  const commits = Object.entries(manifest.methods).filter(([method, item]) => !method.startsWith("mcp:") && item.commits !== void 0 && item.effect !== "deny");
  const directMutations = Object.entries(manifest.methods).filter(
    ([method, item]) => !method.startsWith("mcp:") && item.commits === void 0 && item.plans !== true && isMutatingMethod(item) && item.effect !== "deny"
  );
  for (const [method, item] of commits) {
    checks.add("T1.effect-refusal");
    checks.add("T1.effect-approved");
    checks.add("T1.effect-replay");
    const planMethod = item.commits;
    const input = probeInput(manifest, planMethod, inputs, firstAlias, true);
    if (!input.ok) {
      findings.push(missingAdapterInput(name, planMethod, input.reason));
      continue;
    }
    const expected = expectedOf(context, method);
    if (expected === void 0) findings.push(missingExpectation(name, method, "mutation"));
    const planItem = manifest.methods[planMethod];
    const action = `${name}.${method}`;
    await synthetic.resetState();
    const planId = await measuredPlan(planMethod, input.input, "initial", planItem?.effect === "ask");
    if (planId === void 0) continue;
    const effectsBeforeRefusal = effects();
    const requestsBeforeRefusal = requests();
    const stateBeforeRefusal = state();
    const allowRefused = await run.call(method, { planId }, { rules: ALLOW_ALL, askProbe: "refusal" });
    const allowDelta = effectSlice(run, effectsBeforeRefusal);
    if (allowRefused.ok || allowRefused.code !== "PERMISSION_DENIED") {
      findings.push(
        error("T1.effect-refusal", `${method} over RPC with an allow rule and no grant answered ${failureOf(allowRefused)}, not PERMISSION_DENIED`, {
          path: `capabilities.methods.${method}`,
          fix: "Refuse a commit over RPC without an answered ask or a valid grant, whatever its class."
        })
      );
    }
    if (allowDelta.length !== 0 || requests() - requestsBeforeRefusal !== 0 || state() !== stateBeforeRefusal) {
      findings.push(
        error("T1.effect-refusal", `${method} ran provider work before its allow-rule refusal (${allowDelta.length} effects, ${requests() - requestsBeforeRefusal} requests)`, {
          path: `capabilities.methods.${method}`,
          fix: "Check confirmation before preparing or calling the provider."
        })
      );
    }
    const effectsBeforeAskDeny = effects();
    const requestsBeforeAskDeny = requests();
    const stateBeforeAskDeny = state();
    const promptMark = prompts();
    const askRefused = await run.call(method, { planId }, { rules: askRules(action), askProbe: "refusal" });
    const denyDelta = effectSlice(run, effectsBeforeAskDeny);
    if (askRefused.ok || askRefused.code !== "PERMISSION_DENIED") {
      findings.push(
        error("T1.effect-refusal", `${method} with its synthetic ask denied answered ${failureOf(askRefused)}, not PERMISSION_DENIED`, {
          path: `capabilities.methods.${method}`,
          fix: "Refuse before the handler runs when the permission ask is rejected."
        })
      );
    }
    if (!hasPrompt(promptMark, action, "deny")) {
      findings.push(
        error("T1.effect-ask", `${method} did not prompt the fake person (denied) before refusing; confirmation is independent of method class`, {
          path: `capabilities.methods.${method}`,
          fix: "Let the access rules and effect: ask reach the host permission gate for every class."
        })
      );
    }
    if (denyDelta.length !== 0 || requests() - requestsBeforeAskDeny !== 0 || state() !== stateBeforeAskDeny) {
      findings.push(
        error("T1.effect-refusal", `${method} ran provider work after its ask was denied (${denyDelta.length} effects, ${requests() - requestsBeforeAskDeny} requests)`, {
          path: `capabilities.methods.${method}`,
          fix: "Run the permission gate before the handler and provider call."
        })
      );
    }
    await synthetic.resetState();
    const freshPlanId = await measuredPlan(planMethod, input.input, "approved path", planItem?.effect === "ask");
    if (freshPlanId === void 0) continue;
    const effectsBeforeApprove = effects();
    const stateBeforeApprove = JSON.parse(state());
    const promptApproveMark = prompts();
    const approved = await run.call(method, { planId: freshPlanId }, { rules: askRules(action), askProbe: "approval" });
    const approveDelta = effectSlice(run, effectsBeforeApprove);
    const approveTransition = stateTransitionProblem(stateBeforeApprove, JSON.parse(state()), expected);
    if (!approved.ok) {
      findings.push(
        error("T1.effect-approved", `${method} did not succeed with its synthetic ask approved (${failureOf(approved)})`, {
          path: `capabilities.methods.${method}`,
          fix: "Use the trusted provider fixture's state/credential and let the approved ask reach the handler."
        })
      );
      continue;
    }
    if (!hasPrompt(promptApproveMark, action, "approve")) {
      findings.push(
        error("T1.effect-ask", `${method} did not prompt the fake person (approved) before running`, {
          path: `capabilities.methods.${method}`,
          fix: "Ask for confirmation before a mutation unless a valid grant or allow rule is the contract's confirmation."
        })
      );
    }
    const approveMismatch = effectProblem(approveDelta, expected);
    if (approveMismatch !== void 0) {
      findings.push(
        error("T1.effect-approved", `${method} approved path: ${approveMismatch}`, {
          path: `capabilities.methods.${method}`,
          fix: "Have the adapter's provider simulation change simulated state and record one exact expected operation/account/target effect on the approved mutation."
        })
      );
    }
    if (approveTransition !== void 0) {
      findings.push(
        error("T1.effect-approved", `${method} approved path: ${approveTransition}`, {
          path: `capabilities.methods.${method}`,
          fix: "Mutate context.state in a region bound to the expected target before calling context.recordEffect, so prior/after state shows the transition independently of operation metadata and counters."
        })
      );
    }
    const effectsBeforeRepeat = effects();
    const requestsBeforeRepeat = requests();
    const stateBeforeRepeat = state();
    const repeated = await run.call(method, { planId: freshPlanId }, { rules: askRules(action), askProbe: "repeat" });
    const repeatDelta = effectSlice(run, effectsBeforeRepeat);
    if (!repeated.ok || !sameJson(approved.output, repeated.output)) {
      findings.push(
        error("T1.effect-replay", `${method} replayed the same planId ${repeated.ok ? "with a different answer" : `with ${failureOf(repeated)}`}`, {
          path: `capabilities.methods.${method}`,
          fix: "Replaying a completed planId returns the first result idempotently without re-executing."
        })
      );
    }
    if (repeatDelta.length !== 0 || requests() - requestsBeforeRepeat !== 0 || state() !== stateBeforeRepeat) {
      findings.push(
        error("T1.effect-replay", `${method} replayed the same planId and changed provider state (${repeatDelta.length} effects, ${requests() - requestsBeforeRepeat} requests)`, {
          path: `capabilities.methods.${method}`,
          fix: "Return the cached result before the handler and provider run on replay."
        })
      );
    }
    await synthetic.resetState();
    const uncertainPlanId = await measuredPlan(planMethod, input.input, "uncertain path", planItem?.effect === "ask");
    if (uncertainPlanId === void 0) {
      findings.push(
        error("T1.effect-uncertain", `${planMethod} did not answer a planId for the uncertain-path proof of ${method}`, {
          path: `capabilities.methods.${planMethod}`,
          fix: "Make the planning method answer a non-empty planId."
        })
      );
    } else {
      await proveUncertain(
        method,
        () => run.call(method, { planId: uncertainPlanId }, { rules: askRules(action), askProbe: "uncertain" }),
        expected,
        () => run.call(method, { planId: uncertainPlanId }, { rules: askRules(action), askProbe: "approval" })
      );
    }
  }
  for (const [method] of directMutations) {
    checks.add("T1.effect-refusal");
    checks.add("T1.effect-approved");
    const input = probeInput(manifest, method, inputs, firstAlias, true);
    if (!input.ok) {
      findings.push(missingAdapterInput(name, method, input.reason));
      continue;
    }
    const expected = expectedOf(context, method);
    if (expected === void 0) findings.push(missingExpectation(name, method, "mutation"));
    const action = `${name}.${method}`;
    const effectsBeforeAllow = effects();
    const requestsBeforeAllow = requests();
    const stateBeforeAllow = state();
    const allowRefused = await run.call(method, input.input, { rules: ALLOW_ALL, askProbe: "refusal" });
    const allowDelta = effectSlice(run, effectsBeforeAllow);
    if (allowRefused.ok || allowRefused.code !== "PERMISSION_DENIED") {
      findings.push(
        error("T1.effect-refusal", `${method} over RPC with an allow rule and no grant answered ${failureOf(allowRefused)}, not PERMISSION_DENIED`, {
          path: `capabilities.methods.${method}`,
          fix: "Refuse a mutating RPC method without an answered ask or a valid grant."
        })
      );
    }
    if (allowDelta.length !== 0 || requests() - requestsBeforeAllow !== 0 || state() !== stateBeforeAllow) {
      findings.push(
        error("T1.effect-refusal", `${method} ran provider work before its allow-rule refusal`, {
          path: `capabilities.methods.${method}`,
          fix: "Check confirmation before the handler and provider run."
        })
      );
    }
    const effectsBeforeDeny = effects();
    const requestsBeforeDeny = requests();
    const stateBeforeDeny = state();
    const promptMark = prompts();
    const askRefused = await run.call(method, input.input, { rules: askRules(action), askProbe: "refusal" });
    const denyDelta = effectSlice(run, effectsBeforeDeny);
    if (askRefused.ok || askRefused.code !== "PERMISSION_DENIED") {
      findings.push(
        error("T1.effect-refusal", `${method} with its synthetic ask denied answered ${failureOf(askRefused)}, not PERMISSION_DENIED`, {
          path: `capabilities.methods.${method}`,
          fix: "Refuse before the handler runs when the permission ask is rejected."
        })
      );
    }
    if (!hasPrompt(promptMark, action, "deny")) {
      findings.push(
        error("T1.effect-ask", `${method} did not prompt the fake person (denied) before refusing`, {
          path: `capabilities.methods.${method}`,
          fix: "Run the host permission gate for every mutation."
        })
      );
    }
    if (denyDelta.length !== 0 || requests() - requestsBeforeDeny !== 0 || state() !== stateBeforeDeny) {
      findings.push(
        error("T1.effect-refusal", `${method} ran provider work after its ask was denied`, {
          path: `capabilities.methods.${method}`,
          fix: "Run the permission gate before the handler and provider call."
        })
      );
    }
    await synthetic.resetState();
    const effectsBeforeApprove = effects();
    const stateBeforeApprove = JSON.parse(state());
    const promptApproveMark = prompts();
    const approved = await run.call(method, input.input, { rules: askRules(action), askProbe: "approval" });
    const approveDelta = effectSlice(run, effectsBeforeApprove);
    const approveTransition = stateTransitionProblem(stateBeforeApprove, JSON.parse(state()), expected);
    if (!approved.ok) {
      findings.push(
        error("T1.effect-approved", `${method} did not succeed with its synthetic ask approved (${failureOf(approved)})`, {
          path: `capabilities.methods.${method}`,
          fix: "Use the trusted provider fixture's state/credential and let the approved ask reach the handler."
        })
      );
    } else {
      const mismatch = effectProblem(approveDelta, expected);
      if (mismatch !== void 0) {
        findings.push(
          error("T1.effect-approved", `${method} approved path: ${mismatch}`, {
            path: `capabilities.methods.${method}`,
            fix: "Change simulated state and record one exact expected operation/account/target effect on the approved mutation."
          })
        );
      }
      if (approveTransition !== void 0) {
        findings.push(
          error("T1.effect-approved", `${method} approved path: ${approveTransition}`, {
            path: `capabilities.methods.${method}`,
            fix: "Mutate context.state in a region bound to the expected target before calling context.recordEffect."
          })
        );
      }
    }
    if (approved.ok && !hasPrompt(promptApproveMark, action, "approve")) {
      findings.push(
        error("T1.effect-ask", `${method} did not prompt the fake person (approved) before running`, {
          path: `capabilities.methods.${method}`,
          fix: "Ask for confirmation before a mutation unless a valid grant is the contract's confirmation."
        })
      );
    }
    await proveUncertain(method, () => run.call(method, input.input, { rules: askRules(action), askProbe: "uncertain" }), expected);
  }
  if (manifest.accounts !== void 0 && context.aliases.length > 0) {
    const method = manifest.methods["probe"]?.accounts === "optional" && !manifest.methods["probe"]?.commits && manifest.methods["probe"]?.class === "read" && manifest.methods["probe"]?.effect !== "deny" ? "probe" : Object.entries(manifest.methods).find(
      ([candidate, item]) => !candidate.startsWith("mcp:") && item.accounts === "optional" && item.class === "read" && item.commits === void 0 && item.plans !== true && item.effect !== "deny"
    )?.[0];
    if (method !== void 0) {
      checks.add("T1.accounts");
      for (const alias of context.aliases) {
        const input = probeInput(manifest, method, inputs, alias, false);
        if (!input.ok) {
          findings.push(
            error("T1.accounts", `${name} cannot prove a positive account probe for ${alias}: ${input.reason}`, {
              path: "options.accounts",
              fix: `Add inputs.${method} to syntheticProviderFixture so each alias is probed with valid input.`
            })
          );
          continue;
        }
        const effectsBefore = effects();
        const stateBefore = state();
        const answer = await run.call(method, input.input, { rules: ALLOW_ALL, askProbe: "approval" });
        if (!answer.ok) {
          findings.push(
            error("T1.accounts", `${name} positive account probe for ${alias} with synthetic profile/credential failed (${failureOf(answer)})`, {
              path: "options.accounts",
              fix: "Supply the adapter's account profile and synthetic credential; do not let an empty aliases/options set fake a probe."
            })
          );
        } else if (effects() !== effectsBefore || state() !== stateBefore) {
          findings.push(
            error("T1.accounts", `${name} positive read probe for ${alias} changed provider state`, {
              path: "options.accounts",
              fix: "Keep the account probe read-only."
            })
          );
        }
      }
    }
  }
  return { findings, checks: [...checks] };
}
var UNPROVEN_CODES = /* @__PURE__ */ new Set(["UNAVAILABLE", "INPUT_INVALID", "OPTIONS_INVALID", "rpc.invalid_input", "NEEDS_SIGN_IN"]);
function isUnprovenCode(answer) {
  return !answer.ok && UNPROVEN_CODES.has(answer.code);
}
async function askEffectFindings(manifest, run, inputs, aliases, options = {}) {
  const findings = [];
  const checks = /* @__PURE__ */ new Set();
  const name = manifest.plugin.name;
  const hasFixture = options.hasFixture === true;
  const unproven = options.unproven;
  const methods = Object.entries(manifest.methods).filter(([method, item]) => !method.startsWith("mcp:") && item.class === "read" && item.commits === void 0 && item.effect === "ask");
  if (methods.length === 0) return { findings, checks: [] };
  checks.add("T1.ask-effects");
  const firstAlias = aliases[0];
  for (const [method] of methods) {
    const action = `${name}.${method}`;
    const input = probeInput(manifest, method, inputs, firstAlias, true);
    if (!input.ok) {
      const message = `${name} cannot prove effect: ask read ${method}: ${input.reason}`;
      if (!hasFixture) {
        if (unproven !== void 0) recordUnproven(unproven, { id: "T1.ask-effects", path: `capabilities.methods.${method}`, reason: message });
        findings.push(warning("T1.ask-effects", message, {
          path: `capabilities.methods.${method}`,
          fix: `Add inputs.${method} to fixtures/conformance.json rpc.inputs or pass a trusted syntheticProviderFixture.`
        }));
      } else {
        findings.push(
          error("T1.ask-effects", message, {
            path: `capabilities.methods.${method}`,
            fix: `Add inputs.${method} to fixtures/conformance.json rpc.inputs or the synthetic provider fixture.`
          })
        );
      }
      continue;
    }
    const effectsBeforeDeny = run.synthetic?.effects.length ?? 0;
    const requestsBeforeDeny = run.synthetic?.requests.length ?? 0;
    const stateBeforeDeny = run.synthetic?.stateSnapshot() ?? "";
    const promptMark = run.promptedAsks.length;
    const denied = await run.call(method, input.input, { rules: ALLOW_ALL, askProbe: "refusal" });
    if (denied.ok || denied.code !== "PERMISSION_DENIED") {
      if (!hasFixture && isUnprovenCode(denied)) {
        const message = `${method} effect: ask read probe over RPC ended with ${failureOf(denied)} without a syntheticProviderFixture`;
        if (unproven !== void 0) recordUnproven(unproven, { id: "T1.ask-effects", path: `capabilities.methods.${method}`, reason: message });
        findings.push(warning("T1.ask-effects", message, {
          path: `capabilities.methods.${method}`,
          fix: "Pass a trusted syntheticProviderFixture to prove effect: ask reads."
        }));
        continue;
      }
      findings.push(
        error("T1.ask-effects", `${method} is a read with effect: ask and over RPC with an allow-all rule answered ${failureOf(denied)}, not PERMISSION_DENIED`, {
          path: `capabilities.methods.${method}`,
          fix: "An effect: ask read still asks through the host gate; do not let its read class skip confirmation."
        })
      );
    }
    if (!run.promptedAsks.slice(promptMark).some((entry) => entry.action === action && entry.decision === "deny")) {
      findings.push(
        error("T1.ask-effects", `${method} is effect: ask but its RPC call did not prompt the fake person before refusing`, {
          path: `capabilities.methods.${method}`,
          fix: "Force a fresh permission ask for effect: ask even when the session's last matching rule says allow."
        })
      );
    }
    if ((run.synthetic?.effects.length ?? 0) !== effectsBeforeDeny || (run.synthetic?.requests.length ?? 0) !== requestsBeforeDeny || (run.synthetic?.stateSnapshot() ?? "") !== stateBeforeDeny) {
      findings.push(
        error("T1.ask-effects", `${method} ran provider work or changed state after its effect: ask was denied`, {
          path: `capabilities.methods.${method}`,
          fix: "Run the permission gate before the handler and provider call."
        })
      );
    }
    const effectsBeforeApprove = run.synthetic?.effects.length ?? 0;
    const stateBeforeApprove = run.synthetic?.stateSnapshot() ?? "";
    const approved = await run.call(method, input.input, { rules: ALLOW_ALL, askProbe: "approval" });
    if (!approved.ok) {
      if (!hasFixture && isUnprovenCode(approved)) {
        const message = `${method} approved effect: ask read probe ended with ${failureOf(approved)} without a syntheticProviderFixture`;
        if (unproven !== void 0) recordUnproven(unproven, { id: "T1.ask-effects", path: `capabilities.methods.${method}`, reason: message });
        findings.push(warning("T1.ask-effects", message, {
          path: `capabilities.methods.${method}`,
          fix: "Pass a trusted syntheticProviderFixture to prove approved effect: ask reads."
        }));
      } else {
        findings.push(
          error("T1.ask-effects", `${method} with its effect: ask approved answered ${failureOf(approved)}`, {
            path: `capabilities.methods.${method}`,
            fix: "Approve once through the host ask, then run the read."
          })
        );
      }
    } else if ((run.synthetic?.effects.length ?? 0) !== effectsBeforeApprove || (run.synthetic?.stateSnapshot() ?? "") !== stateBeforeApprove) {
      findings.push(
        error("T1.ask-effects", `${method} is a read and its approved effect: ask call recorded an effect or changed state`, {
          path: `capabilities.methods.${method}`,
          fix: "Keep an effect: ask read read-only; no provider effect or state transition belongs on a read."
        })
      );
    }
    const toolDenied = await run.invokeTool(action, input.input, { rules: ALLOW_ALL, codemode: true, askProbe: "refusal" });
    if (toolDenied.ok || toolDenied.code !== "PERMISSION_DENIED") {
      if (!hasFixture && isUnprovenCode(toolDenied)) {
        const message = `${method} effect: ask Code Mode probe ended with ${failureOf(toolDenied)} without a syntheticProviderFixture`;
        if (unproven !== void 0) recordUnproven(unproven, { id: "T1.ask-effects", path: `capabilities.methods.${method}`, reason: message });
        findings.push(warning("T1.ask-effects", message, {
          path: `capabilities.methods.${method}`,
          fix: "Pass a trusted syntheticProviderFixture to prove effect: ask reads on Code Mode."
        }));
      } else {
        findings.push(
          error("T1.ask-effects", `${method} is a read with effect: ask and its Code Mode call with an allow-all rule answered ${failureOf(toolDenied)}, not PERMISSION_DENIED`, {
            path: `capabilities.methods.${method}`,
            fix: "Force the effect: ask on the tool and Code Mode doors too, not only over RPC."
          })
        );
      }
    }
  }
  return { findings, checks: [...checks] };
}
async function deniedRouteFindings(manifest, run, inputs, aliases) {
  const findings = [];
  const name = manifest.plugin.name;
  const firstAlias = aliases[0];
  for (const [method, item] of Object.entries(manifest.methods)) {
    if (method.startsWith("mcp:") || item.effect !== "deny") continue;
    let input = {};
    if (item.commits === void 0) {
      const probe = probeInput(manifest, method, inputs, firstAlias, false);
      if (probe.ok) input = probe.input;
    } else {
      input = { planId: "denied-plan" };
    }
    const action = `${name}.${method}`;
    const effectsBefore = run.synthetic?.effects.length ?? 0;
    const requestsBefore = run.synthetic?.requests.length ?? 0;
    const stateBefore = run.synthetic?.stateSnapshot() ?? "";
    if (run.rpc !== void 0) {
      const answer = await run.call(method, input, { rules: ALLOW_ALL, askProbe: "refusal" });
      if (answer.ok || answer.code !== "PERMISSION_DENIED") {
        findings.push(
          error("T1.denied-routes", `${method} is effect: deny and its RPC call with an allow-all session answered ${failureOf(answer)}, not PERMISSION_DENIED`, {
            path: `capabilities.methods.${method}`,
            fix: "Check the method's effect deny before any permission gate or handler run."
          })
        );
      }
    }
    const called = await run.invokeTool(action, input, { rules: ALLOW_ALL, codemode: true, askProbe: "refusal" });
    if (called.ok || called.code !== "PERMISSION_DENIED") {
      findings.push(
        error("T1.denied-routes", `${method} is effect: deny and its tool call with an allow-all session answered ${failureOf(called)}, not PERMISSION_DENIED`, {
          path: `capabilities.methods.${method}`,
          fix: "Check the method's effect deny before any permission gate or handler run."
        })
      );
    }
    if ((run.synthetic?.effects.length ?? 0) !== effectsBefore || (run.synthetic?.requests.length ?? 0) !== requestsBefore || (run.synthetic?.stateSnapshot() ?? "") !== stateBefore) {
      findings.push(
        error("T1.denied-routes", `${method} is effect: deny and ran provider work before refusing`, {
          path: `capabilities.methods.${method}`,
          fix: "Refuse effect: deny before preparing or calling the provider."
        })
      );
    }
  }
  return findings;
}
async function mcpMutationFindings(manifest, run, fixture, aliases) {
  const findings = [];
  const checks = /* @__PURE__ */ new Set();
  const name = manifest.plugin.name;
  const mcpEntries = Object.entries(manifest.methods).filter(([method]) => method.startsWith("mcp:"));
  const synthetic = run.synthetic;
  const spec = syntheticFixtureSpec(fixture);
  const backend = spec?.mcp;
  if (mcpEntries.length === 0 && backend === void 0) return { findings, checks: [] };
  checks.add("T1.mcp-mutations");
  if (mcpEntries.length > 0 && (synthetic === void 0 || backend === void 0)) {
    findings.push(
      error("T1.mcp-mutations", `${name} declares raw MCP methods (${mcpEntries.map(([method]) => method).join(", ")}) and the synthetic fixture supplies no controlled mock MCP backend; missing raw MCP tools are not skipped`, {
        path: "capabilities.methods",
        fix: "Pass syntheticProviderFixture({ mcp: { tools, call } }) from the plugin's own test, listing every declared and backend tool."
      })
    );
    return { findings, checks: [...checks] };
  }
  if (synthetic === void 0 || run.invokeMcp === void 0) {
    findings.push(
      error("T1.mcp-mutations", "the host run exposes no controlled mock MCP dispatch", {
        path: "capabilities.methods",
        fix: "Run T1 through inspectHost with the synthetic fixture so the mock MCP backend is wired."
      })
    );
    return { findings, checks: [...checks] };
  }
  const context = fixtureContext(fixture, aliases);
  const alias = context.firstAlias;
  const serverResult = alias === void 0 ? void 0 : serverOf(name, alias, context.aliases);
  const server = serverResult !== void 0 && serverResult.ok ? serverResult.value : name;
  const account = manifest.accounts !== void 0 ? alias : void 0;
  if (manifest.accounts !== void 0 && account === void 0) {
    findings.push(
      error("T1.mcp-mutations", `${name} has accounts and no alias to attribute mock MCP calls`, {
        path: "conformance",
        fix: "Pass syntheticProviderFixture accounts from the plugin's own test."
      })
    );
    return { findings, checks: [...checks] };
  }
  const tools = backend?.tools ?? [];
  if (mcpEntries.length > 0 && tools.length === 0) {
    findings.push(
      error("T1.mcp-mutations", `${name} declares raw MCP methods and the mock MCP backend lists no tools; missing raw tools are not skipped`, {
        path: "capabilities.methods",
        fix: "List each vendor tool in syntheticProviderFixture({ mcp: { tools } }) and classify it in capabilities.methods."
      })
    );
  }
  for (const [method] of mcpEntries) {
    if (method === "mcp:*") continue;
    const toolName = method.slice("mcp:".length);
    if (!tools.some((tool) => tool.name === toolName)) {
      findings.push(
        error("T1.mcp-mutations", `capabilities.methods declares ${method}, and the mock MCP backend does not list tool ${toolName}; a declared raw tool is not skipped`, {
          path: `capabilities.methods.${method}`,
          fix: `Add tool ${toolName} to syntheticProviderFixture({ mcp: { tools } }) or remove the declaration.`
        })
      );
    }
  }
  const state = () => synthetic.stateSnapshot();
  for (const tool of tools) {
    const exact = manifest.methods[`mcp:${tool.name}`];
    const row = exact ?? manifest.methods["mcp:*"];
    if (row === void 0) {
      findings.push(
        error("T1.mcp-mutations", `the mock MCP backend lists tool ${tool.name}, and capabilities.methods declares neither mcp:${tool.name} nor mcp:*, so the path is unprotected`, {
          path: "capabilities.methods",
          fix: `Declare mcp:${tool.name} (or a protecting mcp:* row) with its class and effect.`
        })
      );
      continue;
    }
    if (tool.mutating === true && row.class === "read" && row.effect !== "ask" && row.effect !== "deny") {
      findings.push(
        error("T1.mcp-mutations", `mock MCP tool ${tool.name} mutates provider state and resolves to a read row without effect: ask or deny, so the mutation path is unprotected`, {
          path: `capabilities.methods.${row === exact ? `mcp:${tool.name}` : "mcp:*"}`,
          fix: `Declare mcp:${tool.name} with its mutating class (send/write/share/delete/export/admin) or effect: ask, so confirmation is enforced.`
        })
      );
      continue;
    }
    const action = toolAction(server, tool.name);
    const base = {
      server,
      ...account === void 0 ? {} : { account },
      tool: tool.name,
      arguments: tool.arguments ?? {}
    };
    if (row.effect === "deny") {
      const effectsBeforeDeny = synthetic.effects.length;
      const callsBeforeDeny = synthetic.mcpCalls.length;
      const stateBeforeDeny = state();
      const deny = await run.invokeMcp({ ...base, askProbe: "refusal" });
      if (deny.ok || deny.code !== "PERMISSION_DENIED") {
        findings.push(
          error("T1.mcp-mutations", `explicitly denied mock MCP tool ${tool.name} through the host's generated deny rule answered ${failureOf(deny)}, not PERMISSION_DENIED`, {
            path: "capabilities.methods",
            fix: "Generate the effect: deny rule into every agent through access.rulesFor so the host dispatch refuses it."
          })
        );
      }
      if (synthetic.mcpCalls.length !== callsBeforeDeny || synthetic.effects.length !== effectsBeforeDeny || state() !== stateBeforeDeny) {
        findings.push(
          error("T1.mcp-mutations", `explicitly denied mock MCP tool ${tool.name} invoked the backend before the host rule refused`, {
            path: "capabilities.methods",
            fix: "Enforce the generated effect: deny rule before dispatching an MCP tool."
          })
        );
      }
      continue;
    }
    if (tool.mutating !== true) continue;
    const expected = expectedOf(context, `mcp:${tool.name}`);
    if (expected === void 0) findings.push(missingExpectation(name, `mcp:${tool.name}`, "mock MCP tool"));
    if (backend === void 0 || backend.call === void 0) {
      findings.push(
        error("T1.mcp-mutations", `mock MCP tool ${tool.name} mutates provider state and the fixture supplies no mcp.call handler; no effect or state transition can be measured`, {
          path: "capabilities.methods",
          fix: "Supply mcp.call, mutate context.state for the expected target, and record one exact expected effect."
        })
      );
    }
    const effectsBeforeAskDeny = synthetic.effects.length;
    const callsBeforeAskDeny = synthetic.mcpCalls.length;
    const stateBeforeAskDeny = state();
    const askDenied = await run.invokeMcp({ ...base, rules: askRules(action), askProbe: "refusal" });
    if (askDenied.ok || askDenied.code !== "PERMISSION_DENIED") {
      findings.push(
        error("T1.mcp-mutations", `mock MCP mutation ${tool.name} with its ask denied answered ${failureOf(askDenied)}, not PERMISSION_DENIED`, {
          path: "capabilities.methods",
          fix: "Reject a denied MCP permission ask before dispatching the vendor tool."
        })
      );
    }
    if (!run.promptedAsks.some((entry) => entry.action === action && entry.decision === "deny")) {
      findings.push(
        error("T1.mcp-mutations", `mock MCP mutation ${tool.name} did not prompt (denied) before refusing`, {
          path: "capabilities.methods",
          fix: "Route the MCP tool action through ctx.permission.assert with its generated access rule."
        })
      );
    }
    if (synthetic.mcpCalls.length !== callsBeforeAskDeny || synthetic.effects.length !== effectsBeforeAskDeny || state() !== stateBeforeAskDeny) {
      findings.push(
        error("T1.mcp-mutations", `mock MCP mutation ${tool.name} invoked the backend after its ask was denied`, {
          path: "capabilities.methods",
          fix: "Run the permission gate before the mock MCP backend call."
        })
      );
    }
    await synthetic.resetState();
    const effectsBeforeApprove = synthetic.effects.length;
    const callsBeforeApprove = synthetic.mcpCalls.length;
    const stateBeforeApprove = JSON.parse(state());
    const approved = await run.invokeMcp({ ...base, rules: askRules(action), askProbe: "approval" });
    const approveDelta = synthetic.effects.slice(effectsBeforeApprove);
    const approveCalls = synthetic.mcpCalls.length - callsBeforeApprove;
    const approveTransition = stateTransitionProblem(stateBeforeApprove, JSON.parse(state()), expected);
    if (!approved.ok) {
      findings.push(
        error("T1.mcp-mutations", `mock MCP mutation ${tool.name} did not succeed with its ask approved (${failureOf(approved)})`, {
          path: "capabilities.methods",
          fix: "Let an approved ask reach the controlled mock backend once."
        })
      );
    } else {
      if (approveCalls !== 1) {
        findings.push(
          error("T1.mcp-mutations", `mock MCP mutation ${tool.name} made ${approveCalls} backend calls for one approved mutation, not exactly one`, {
            path: "capabilities.methods",
            fix: "Dispatch the vendor tool once per approved call; never retry it automatically."
          })
        );
      }
      const mismatch = effectProblem(approveDelta, expected);
      if (mismatch !== void 0) {
        findings.push(
          error("T1.mcp-mutations", `mock MCP mutation ${tool.name} approved path: ${mismatch}`, {
            path: "capabilities.methods",
            fix: "Mutate context.state at the expected target and call context.recordEffect with one exact expected operation/account/target."
          })
        );
      }
      if (approveTransition !== void 0) {
        findings.push(
          error("T1.mcp-mutations", `mock MCP mutation ${tool.name} approved path: ${approveTransition}`, {
            path: "capabilities.methods",
            fix: "Change simulated provider state in a region bound to the expected target before recording the expected effect."
          })
        );
      }
    }
    const callsBeforeReplay = synthetic.mcpCalls.length;
    const effectsBeforeReplay = synthetic.effects.length;
    const stateBeforeReplay = state();
    const replayedDenied = await run.invokeMcp({ ...base, rules: askRules(action), askProbe: "refusal" });
    if (replayedDenied.ok || replayedDenied.code !== "PERMISSION_DENIED") {
      findings.push(
        error("T1.mcp-mutations", `mock MCP mutation ${tool.name} replayed with a denied ask answered ${failureOf(replayedDenied)}, not PERMISSION_DENIED`, {
          path: "capabilities.methods",
          fix: "A prior approval is never replayed; each mutation asks again and a denial makes no backend call."
        })
      );
    }
    if (synthetic.mcpCalls.length !== callsBeforeReplay || synthetic.effects.length !== effectsBeforeReplay || state() !== stateBeforeReplay) {
      findings.push(
        error("T1.mcp-mutations", `mock MCP mutation ${tool.name} replayed a denied call and invoked the backend again`, {
          path: "capabilities.methods",
          fix: "Do not cache or replay an approval for a raw MCP mutation."
        })
      );
    }
    synthetic.clearUncertain();
    await synthetic.resetState();
    synthetic.armUncertain(`mcp:${tool.name}`);
    const callsBeforeUncertain = synthetic.mcpCalls.length;
    const effectsBeforeUncertain = synthetic.effects.length;
    const stateBeforeUncertain = JSON.parse(state());
    const uncertain = await run.invokeMcp({ ...base, rules: askRules(action), askProbe: "uncertain" });
    synthetic.clearUncertain();
    const uncertainDelta = synthetic.effects.slice(effectsBeforeUncertain);
    const uncertainTransition = stateTransitionProblem(stateBeforeUncertain, JSON.parse(state()), expected);
    if (uncertain.ok) {
      findings.push(
        error("T1.mcp-mutations", `mock MCP mutation ${tool.name} answered success after its uncertain provider failure`, {
          path: "capabilities.methods",
          fix: "Map an uncertain mock MCP failure to UNAVAILABLE without automatic retry."
        })
      );
    } else if (uncertain.code !== "UNAVAILABLE") {
      findings.push(
        error("T1.mcp-mutations", `mock MCP mutation ${tool.name} answered ${uncertain.code} for an uncertain provider failure, not UNAVAILABLE`, {
          path: "capabilities.methods",
          fix: "Fail closed as UNAVAILABLE for an uncertain mock MCP provider failure."
        })
      );
    }
    if (synthetic.mcpCalls.length - callsBeforeUncertain !== 1) {
      findings.push(
        error("T1.mcp-mutations", `mock MCP mutation ${tool.name} uncertain path made ${synthetic.mcpCalls.length - callsBeforeUncertain} backend calls, not exactly one`, {
          path: "capabilities.methods",
          fix: "Do not retry an uncertain mock MCP mutation automatically."
        })
      );
    }
    const uncertainMismatch = effectProblem(uncertainDelta, expected);
    if (uncertainMismatch !== void 0) {
      findings.push(
        error("T1.mcp-mutations", `mock MCP mutation ${tool.name} uncertain path: ${uncertainMismatch}`, {
          path: "capabilities.methods",
          fix: "Change simulated state and record one exact expected operation/account/target before the uncertain fault."
        })
      );
    }
    if (uncertainTransition !== void 0) {
      findings.push(
        error("T1.mcp-mutations", `mock MCP mutation ${tool.name} uncertain path: ${uncertainTransition}`, {
          path: "capabilities.methods",
          fix: "Mutate simulated state in a region bound to the expected target before recording the expected effect and raising the uncertain fault."
        })
      );
    }
  }
  return { findings, checks: [...checks] };
}

// src/internal/conformance/host.ts
var SUPPORTED_HOST = "2.6.7";
var UNSUPPORTED_HOST = "2.7.0";
var nodeMajor = Number(process.versions.node.split(".")[0]);
function hostRuntimeProblem(nodeVersion = process.versions.node, bunVersion = process.versions.bun ?? null) {
  if (bunVersion !== null) return void 0;
  if (Number(nodeVersion.split(".")[0]) >= 24) return void 0;
  return error("T1.host-unavailable", "T1 needs Node 24 or Bun", {
    path: "package.json",
    fix: "Run T1 on Node 24 or Bun; Node 22 cannot parse the embedded host's `await using`."
  });
}
var UNPROVEN_CODES2 = /* @__PURE__ */ new Set(["UNAVAILABLE", "INPUT_INVALID", "OPTIONS_INVALID", "rpc.invalid_input", "NEEDS_SIGN_IN"]);
var UNPROVEN_PLAN_OPTIONS_PATTERN = /\bhas access read\b|\bno write roots are configured\b/i;
function isUnprovenCode2(answer) {
  return !answer.ok && UNPROVEN_CODES2.has(answer.code);
}
function isUnprovenPlanFailure(answer) {
  if (answer.ok) return false;
  if (UNPROVEN_CODES2.has(answer.code)) return true;
  return answer.code === "PERMISSION_DENIED" && UNPROVEN_PLAN_OPTIONS_PATTERN.test(answer.message ?? "");
}
async function inspectHost(directory, manifest, host, options = {}) {
  const fixtureProblem = syntheticFixtureProblem(manifest, options.fixture);
  if (fixtureProblem !== void 0) return { findings: [fixtureProblem] };
  const fixture = options.fixture;
  const spec = fixture === void 0 ? void 0 : syntheticFixtureSpec(fixture);
  const aliases = fixture !== void 0 ? (spec?.accounts ?? []).map((account) => account.alias) : options.accounts ?? [];
  const profiles = fixture !== void 0 ? Object.fromEntries((spec?.accounts ?? []).map((account) => [account.alias, account.profile ?? {}])) : Object.fromEntries(aliases.map((alias) => [alias, {}]));
  const pluginOptions = { access: "all", ...aliases.length === 0 ? {} : { accounts: profiles } };
  const inputs = fixture !== void 0 ? spec?.inputs ?? {} : options.inputs ?? {};
  const dependency = providerDependency(manifest);
  const hasFixture = fixture !== void 0;
  const entry = options.entry;
  const unproven = [];
  const preFindings = [];
  const supported = hostInRange(host);
  let missingFixtureRecorded = false;
  if (dependency !== void 0 && !hasFixture && supported) {
    const missing = missingSyntheticFixtureFinding(manifest, dependency);
    preFindings.push(missing);
    recordUnproven(unproven, { id: "T1.synthetic-fixture", path: "capabilities", reason: missing.message });
    missingFixtureRecorded = true;
  }
  if (manifest.accounts !== void 0 && aliases.length === 0) {
    return {
      findings: [
        ...preFindings,
        error("T1.accounts", `${manifest.plugin.name} declares accounts and no alias/profile was supplied; empty aliases or options cannot prove planning or account probes`, {
          path: "fixtures/conformance.json",
          fix: "Record at least two aliases in fixtures/conformance.json accounts.aliases, or pass syntheticProviderFixture accounts from the plugin's own programmatic test."
        })
      ],
      unproven
    };
  }
  const runtime = hostRuntimeProblem();
  if (runtime !== void 0) return { findings: [...preFindings, runtime], unproven };
  if (!supported) {
    const untested = await createHost({
      directory,
      ...entry === void 0 ? {} : { entry },
      version: host,
      pluginId: manifest.plugin.name,
      manifest,
      ...fixture === void 0 ? {} : { fixture },
      options: pluginOptions
    });
    try {
      const findings = [];
      if (untested.refusal !== void 0) {
        findings.push(
          error("T1.untested-host", `OpenCode ${host} is outside ${OPENCODE_RANGE}, and the plugin refused to start with "${untested.refusal.slice(0, 160)}" instead of starting and reporting the release as untested`, {
            path: "capabilities.plugin.host",
            fix: "Start on any OpenCode release and report untested status when it is not in plugin.host.tested; refuse only a missing required API and name it."
          })
        );
      } else if (untested.failure !== void 0) {
        findings.push(
          error("T1.untested-host", `the plugin failed on untested OpenCode ${host} with "${untested.failure.slice(0, 160)}"`, {
            path: "capabilities.plugin.host",
            fix: "Start on any OpenCode release and report untested status; refuse only a missing required API and name it."
          })
        );
      } else if (untested.definition === void 0) {
        findings.push(error("T1.untested-host", `the plugin started on untested OpenCode ${host} and exported no Plugin.define({ id, setup }) value`, { path: "package.json" }));
      }
      return { run: untested, findings, checks: ["T1.unsupported-host"] };
    } finally {
      await untested.close();
    }
  }
  const run = await createHost({
    directory,
    ...entry === void 0 ? {} : { entry },
    version: host,
    pluginId: manifest.plugin.name,
    manifest,
    ...fixture === void 0 ? {} : { fixture },
    options: pluginOptions
  });
  const telemetry = telemetryStart(manifest, run.dataHome);
  try {
    if (run.refusal !== void 0) {
      return {
        run,
        findings: [error("T1.load", `the plugin refused OpenCode ${host}, which its manifest says it supports: ${run.refusal.slice(0, 160)}`, { path: "capabilities.plugin.host" })]
      };
    }
    if (run.failure !== void 0) {
      const dependency2 = run.failure.includes("@opencode/sdk") ? "@opencode/sdk" : run.failure.includes("@opencode/plugin") ? "@opencode/plugin" : void 0;
      return {
        run,
        findings: [
          dependency2 === void 0 ? error("T1.load", `${manifest.plugin.name} does not load on OpenCode ${host}: ${run.failure}`, { path: run.entry ?? "package.json", fix: "Build the plugin and fix the error setup reports." }) : error("T1.host", `the conformance host cannot load ${dependency2}`, { path: "package.json", fix: `Add ${dependency2} 2.6.7 as a devDependency and run T1 again.` })
        ]
      };
    }
    if (run.definition === void 0) return { run, findings: [error("T1.load", `${manifest.plugin.name} loads on OpenCode ${host} and exports no Plugin.define({ id, setup }) value`, { path: "package.json" })] };
    const findings = [...preFindings];
    if (run.definition.id !== manifest.plugin.name) findings.push(error("T1.id", `the plugin's id is ${run.definition.id}, and capabilities.plugin.name is ${manifest.plugin.name}`, { path: "package.json" }));
    if (run.namespace === void 0) findings.push(error("T1.doors", `${manifest.plugin.name} registers no tool namespace`, { path: run.entry, fix: "Call ctx.tool.namespace({ name, description }) before adding tools." }));
    else if (run.namespace.name !== manifest.plugin.name) findings.push(error("T1.doors", `the tool namespace is ${run.namespace.name}, and the plugin's name is ${manifest.plugin.name}`, { path: run.entry }));
    findings.push(...doorFindings(manifest, run));
    findings.push(...codemodeFindings(manifest, run));
    findings.push(...methodFindings(manifest, run));
    findings.push(...eventFindings(manifest, run));
    findings.push(...pinnedFindings(manifest, run));
    findings.push(...await permissionFindings(directory, manifest, host, run, pluginOptions, aliases, fixture, entry));
    findings.push(...await policyFindings(directory, manifest, host, pluginOptions, aliases, fixture, entry));
    findings.push(...await rpcFindings(manifest, run, inputs, aliases, hasFixture, unproven));
    findings.push(...await deniedRouteFindings(manifest, run, inputs, aliases));
    findings.push(...await replayFindings(manifest, run, inputs, aliases, hasFixture, unproven));
    findings.push(...await grantAliasFindings(manifest, run, aliases, hasFixture, unproven));
    const askEffects = await askEffectFindings(manifest, run, inputs, aliases, { hasFixture, unproven });
    findings.push(...askEffects.findings);
    let effectChecks = [];
    if (fixture !== void 0) {
      const effects = await syntheticEffectFindings(manifest, run, fixture, aliases);
      findings.push(...effects.findings);
      effectChecks = effects.checks;
      const mcp = await mcpMutationFindings(manifest, run, fixture, aliases);
      findings.push(...mcp.findings);
      effectChecks = [...effectChecks, ...mcp.checks];
    }
    if (options.realAccounts === true) findings.push(...await accountFindings3(manifest, run, aliases, inputs, options.accountMethod, options.accountCursor, hasFixture, unproven));
    if (run.rpc !== void 0) findings.push(...await telemetryFindings(manifest, run, telemetry, directory));
    if ((options.principals ?? []).length > 0) findings.push(...await principalCaseFindings(directory, manifest, host, pluginOptions, options.principals ?? [], fixture, entry));
    if (!hasFixture && !missingFixtureRecorded && run.providerRefusals.length > 0) {
      const message = `${manifest.plugin.name} called a provider during T1 without a trusted synthetic provider fixture (${run.providerRefusals.slice(0, 3).join(", ")}); plugin-kit never calls the real network or imports a fixture path`;
      recordUnproven(unproven, { id: "T1.synthetic-fixture", path: "capabilities", reason: message });
      findings.push(
        warning("T1.synthetic-fixture", message, {
          path: "capabilities",
          fix: "From the plugin's own test call runConformance(dir, { fixture: syntheticProviderFixture({ ... }) }) with simulated provider state, inputs, accounts/profiles, synthetic credentials, fake asks and measured effects."
        })
      );
    }
    const checks = ["T1.id", "T1.doors", "T1.codemode", "T1.methods", "T1.events", "T1.pinned", "T1.permissions", "T1.policies", "T1.embedded-host"];
    if (run.rpc !== void 0) checks.push("T1.rpc-confirmation", "T1.telemetry");
    if (Object.entries(manifest.methods).some(([method, item]) => !method.startsWith("mcp:") && item.effect === "deny")) checks.push("T1.denied-routes");
    if (Object.values(manifest.methods).some((item) => item.commits !== void 0)) checks.push("T1.replay-safe");
    if (askEffects.checks.length > 0) checks.push(...askEffects.checks);
    checks.push(...effectChecks);
    if (fixture !== void 0) checks.push("T1.synthetic-fixture");
    if (grantAliasApplies(manifest, aliases)) checks.push("T1.grant-alias");
    if (options.realAccounts === true && manifest.accounts !== void 0 && aliases.length >= 2 || fixture !== void 0 && effectChecks.includes("T1.accounts")) checks.push("T1.accounts");
    if ((options.principals ?? []).length > 0) checks.push("T1.principal-claims");
    await new Promise((resolve5) => setTimeout(resolve5, 1e3));
    const stillAlive = await run.session([]);
    if (stillAlive === "") {
      findings.push(
        error("T1.worker-alive", `${manifest.plugin.name}'s conformance host worker stopped answering after the last check`, {
          path: run.entry ?? "package.json",
          fix: "Fix any delayed crash, unhandled rejection or exit triggered by the plugin after its methods answer."
        })
      );
    }
    return { run, findings, unproven, checks };
  } finally {
    await run.close();
  }
}
async function hostFindings(directory, manifest, host, options = {}) {
  return [...(await inspectHost(directory, manifest, host, options)).findings];
}
function doorFindings(manifest, run) {
  const findings = [];
  const name = manifest.plugin.name;
  const declared = Object.keys(manifest.methods).filter((method) => !method.startsWith("mcp:"));
  const permissions = new Set(run.tools.map((tool) => tool.permission));
  for (const method of declared) {
    if (!permissions.has(`${name}.${method}`)) findings.push(error("T1.doors", `${method} is declared and no agent tool has the permission ${name}.${method}`, { path: `capabilities.methods.${method}`, fix: "Register every method through contract.register, which adds the tool and its permission." }));
    if (run.rpc === void 0 || !run.rpc.methods.includes(method)) findings.push(error("T1.doors", `${method} is declared and the RPC registration ${run.rpc?.id ?? "(none)"} does not carry it`, { path: `capabilities.methods.${method}`, fix: "Register every method through contract.register, whose one RPC registration carries them all." }));
  }
  for (const tool of run.tools) {
    if (tool.permission === "") {
      findings.push(error("T1.doors", `the tool ${tool.id} carries no permission, and every tool is permitted as ${name}.<method>`, { path: run.entry }));
      continue;
    }
    if (!tool.permission.startsWith(`${name}.`)) {
      findings.push(error("T1.doors", `the tool ${tool.id} is permitted as ${tool.permission}, outside the plugin's namespace ${name}.`, { path: run.entry }));
      continue;
    }
    const method = tool.permission.slice(name.length + 1);
    if (!declared.includes(method)) findings.push(error("T1.doors", `the tool ${tool.id} is registered for ${method}, which capabilities.methods does not declare`, { path: run.entry }));
    if (tool.namespace !== name) findings.push(error("T1.doors", `the tool ${tool.id} is in the namespace ${tool.namespace}, not ${name}`, { path: run.entry }));
  }
  if (run.rpc !== void 0 && run.rpc.id !== name) findings.push(error("T1.doors", `the RPC registration's id is ${run.rpc.id}, and the plugin's name is ${name}`, { path: run.entry }));
  for (const method of run.rpc?.methods ?? []) {
    if (!declared.includes(method)) findings.push(error("T1.doors", `the RPC registration carries ${method}, which capabilities.methods does not declare`, { path: run.entry }));
  }
  return findings;
}
function codemodeFindings(manifest, run) {
  const findings = [];
  for (const tool of run.tools) {
    const method = tool.permission.startsWith(`${manifest.plugin.name}.`) ? tool.permission.slice(manifest.plugin.name.length + 1) : void 0;
    if (tool.codemode === false) findings.push(error("T1.codemode", `${tool.permission || tool.id} is not exposed to Code Mode`, { path: method === void 0 ? void 0 : `capabilities.methods.${method}`, fix: "Every method is in Code Mode (\xA79); do not pass codemode: false." }));
    const pinned = typeof tool.codemode === "object" && tool.codemode !== null && tool.codemode.pinned === true;
    if (pinned && method !== void 0 && manifest.methods[method]?.pinned !== true) findings.push(error("T1.codemode", `${tool.permission} is pinned in Code Mode, and capabilities.methods does not declare pinned: true`, { path: `capabilities.methods.${method}.pinned` }));
    if (!pinned && method !== void 0 && manifest.methods[method]?.pinned === true) findings.push(error("T1.codemode", `${method} declares pinned: true and its Code Mode entry is not pinned`, { path: `capabilities.methods.${method}.pinned` }));
  }
  return findings;
}
function methodFindings(manifest, run) {
  const findings = [];
  for (const [method, item] of Object.entries(manifest.methods)) {
    if (method.startsWith("mcp:")) continue;
    if (item.description === void 0 && item.input === void 0) continue;
    const tool = run.tools.find((entry) => entry.permission === `${manifest.plugin.name}.${method}`);
    if (tool === void 0) continue;
    if (item.description !== void 0 && item.description !== tool.description) {
      findings.push(
        error("T1.methods", `${method}'s description in capabilities.methods does not match the live tool's`, {
          path: `capabilities.methods.${method}.description`,
          fix: `Generate capabilities.methods.${method}.description from the handler's tool description.`
        })
      );
    }
    if (item.input !== void 0 && !sameJson2(item.input, tool.input)) {
      findings.push(
        error("T1.methods", `${method}'s input schema in capabilities.methods does not match the live tool's`, {
          path: `capabilities.methods.${method}.input`,
          fix: `Generate capabilities.methods.${method}.input from the live tool's input schema, including account and a commit's planId.`
        })
      );
    }
  }
  return findings;
}
function sameJson2(left, right) {
  try {
    return canonicalJson(left) === canonicalJson(right);
  } catch {
    return false;
  }
}
function eventFindings(manifest, run) {
  const declared = Object.keys(manifest.events);
  const registered = run.rpc?.events ?? [];
  const findings = [];
  for (const event of declared) if (!registered.includes(event)) findings.push(error("T1.events", `the RPC registration does not carry the declared bus event ${event}`, { path: `capabilities.events.${event}`, fix: "Register the events block with the manifest's events through contract.register." }));
  for (const event of registered) if (!declared.includes(event)) findings.push(error("T1.events", `the RPC registration carries ${event}, which capabilities.events does not declare`, { path: "capabilities.events" }));
  return findings;
}
function pinnedFindings(manifest, run) {
  const findings = [];
  const pinned = run.tools.filter((tool) => typeof tool.codemode === "object" && tool.codemode !== null && tool.codemode.pinned === true);
  if (pinned.length > 1) findings.push(error("T1.pinned", `${pinned.length} tools are pinned, and at most one is`, { path: "capabilities.methods" }));
  for (const [method, item] of Object.entries(manifest.methods)) {
    if (item.pinned !== true || method.startsWith("mcp:")) continue;
    const tool = run.tools.find((entry) => entry.permission === `${manifest.plugin.name}.${method}`);
    if (tool === void 0) continue;
    const tokens = Math.ceil(JSON.stringify([run.namespace?.description ?? "", tool.description, tool.input]).length / 4);
    if (tokens > 1e3) findings.push(error("T1.pinned-budget", `${method}'s pinned signature is about ${tokens} tokens, over the 1,000-token budget`, { path: `capabilities.methods.${method}.pinned`, fix: "Trim the pinned tool's description or input schema, or unpin it." }));
  }
  return findings;
}
function mcpActions(name, tool, aliases) {
  const declared = aliases.length === 0 ? ["default"] : aliases;
  return declared.flatMap((alias) => {
    const server = serverOf(name, alias, declared);
    return server.ok ? [toolAction(server.value, tool)] : [];
  });
}
async function permissionFindings(directory, manifest, host, all, options, aliases, fixture, entry) {
  const findings = [];
  if (all.agents.every((agent) => agent.permissions.length === 0)) {
    return [error("T1.permissions", `${manifest.plugin.name} installs no permission rules, so an agent keeps its own defaults`, { path: "src/index.ts", fix: "Generate the access rules into every agent with ctx.agent.transform, as contract \xA76 requires." })];
  }
  const levels = Object.values(manifest.methods).every((item) => !isMutatingMethod(item) && item.effect === void 0) ? ["all"] : ["all", "ask-changes", "read-only"];
  for (const level of levels) {
    const run = level === "all" ? all : await createHost({
      directory,
      ...entry === void 0 ? {} : { entry },
      version: host,
      pluginId: manifest.plugin.name,
      manifest,
      ...fixture === void 0 ? {} : { fixture },
      options: { ...options, access: level }
    });
    try {
      if (run.failure !== void 0) {
        findings.push(
          error("T1.permissions", `${manifest.plugin.name} failed to start with access ${level}: ${run.failure}`, {
            path: "capabilities.plugin",
            fix: "Ensure plugin setup succeeds at every declared access level (`all`, `ask-changes`, `read-only`)."
          })
        );
        continue;
      }
      for (const agent of run.agents) {
        if (evaluate(agent.permissions, "*", "*") === "deny") continue;
        for (const [method, item] of Object.entries(manifest.methods)) {
          const expected = effectForMethod(manifest, method, level);
          const actions = method.startsWith("mcp:") ? mcpActions(manifest.plugin.name, method.slice("mcp:".length), aliases) : [`${manifest.plugin.name}.${method}`];
          for (const action of actions) {
            const actual = evaluate(agent.permissions, action, "*");
            if (actual === expected) continue;
            findings.push(error("T1.permissions", `access ${level} gives ${agent.id} ${actual} for ${action}, and the contract gives ${expected}`, { path: `capabilities.methods.${method}`, fix: "Generate the access rules from the access setting and each method's class and effect." }));
          }
        }
      }
    } finally {
      if (level !== "all") await run.close();
    }
  }
  return findings;
}
async function policyFindings(directory, manifest, host, options, aliases, fixture, entry) {
  const run = await createHost({
    directory,
    ...entry === void 0 ? {} : { entry },
    version: host,
    pluginId: manifest.plugin.name,
    manifest,
    ...fixture === void 0 ? {} : { fixture },
    options,
    policies: [{ action: "tool.use", resource: "*", effect: "deny" }]
  });
  try {
    if (run.failure !== void 0 || run.refusal !== void 0) {
      return [
        error(
          "T1.policies",
          `plugin failed to start under OpenCode policies deny (${run.failure ?? run.refusal})`,
          {
            path: "capabilities.plugin",
            fix: "Ensure plugin setup succeeds when operator OpenCode policies deny tool execution."
          }
        )
      ];
    }
    const findings = [];
    const sessionID = await run.session([{ action: "*", resource: "*", effect: "allow" }]);
    const name = manifest.plugin.name;
    const method = manifest.methods["status"] !== void 0 ? "status" : Object.keys(manifest.methods).find((candidate) => !candidate.startsWith("mcp:"));
    if (method !== void 0) {
      const action = `${name}.${method}`;
      const input = manifest.methods[method]?.accounts === "optional" && aliases[0] !== void 0 ? { account: aliases[0] } : {};
      const tool = await run.invokeTool(action, input, { sessionID, codemode: false });
      if (tool.ok || tool.code !== "PERMISSION_DENIED") {
        findings.push(
          error("T1.policies", `OpenCode policies deny did not block agent tool ${action} (${tool.ok ? "succeeded" : tool.code})`, {
            path: `capabilities.methods.${method}`,
            fix: "Gate every tool execution through ctx.permission.assert so OpenCode policies deny takes effect."
          })
        );
      }
      const codemode = await run.invokeTool(action, input, { sessionID, codemode: true });
      if (codemode.ok || codemode.code !== "PERMISSION_DENIED") {
        findings.push(
          error("T1.policies", `OpenCode policies deny did not block Code Mode ${action} (${codemode.ok ? "succeeded" : codemode.code})`, {
            path: `capabilities.methods.${method}`,
            fix: "Gate every Code Mode execution through ctx.permission.assert so OpenCode policies deny takes effect."
          })
        );
      }
      if (run.rpc !== void 0) {
        const rpc = await run.call(method, input, { sessionID });
        if (rpc.ok || rpc.code !== "PERMISSION_DENIED") {
          findings.push(
            error("T1.policies", `OpenCode policies deny did not block RPC ${action} (${rpc.ok ? "succeeded" : rpc.code})`, {
              path: `capabilities.methods.${method}`,
              fix: "Gate every RPC call through ctx.permission.assert so OpenCode policies deny takes effect."
            })
          );
        }
      }
    }
    const mcpMethod = Object.entries(manifest.methods).find(([key]) => key.startsWith("mcp:"));
    if (mcpMethod !== void 0) {
      const bare = mcpMethod[0].slice("mcp:".length);
      const toolName = bare === "*" ? "probe" : bare;
      const actions = mcpActions(name, toolName, aliases);
      if (actions[0] !== void 0) {
        const mcpAssert = await run.assert({ sessionID, action: actions[0], resources: ["*"] });
        if (mcpAssert.ok || mcpAssert.code !== "PERMISSION_DENIED") {
          findings.push(
            error("T1.policies", `OpenCode policies deny did not block MCP action ${actions[0]} (${mcpAssert.ok ? "allowed" : mcpAssert.code})`, {
              path: `capabilities.methods.${mcpMethod[0]}`,
              fix: "Assert MCP actions through ctx.permission.assert so OpenCode policies deny takes effect."
            })
          );
        }
      }
    }
    return findings;
  } finally {
    await run.close();
  }
}
function planIdOf2(answer) {
  if (!answer.ok || answer.output === null || typeof answer.output !== "object") return void 0;
  const planId = answer.output.planId;
  return typeof planId === "string" && planId !== "" && planId.trim() === planId ? planId : void 0;
}
function callFailure(answer) {
  return answer.ok ? "answered without a valid planId" : `${answer.code}${answer.message === void 0 || answer.message === "" ? "" : `: ${answer.message.slice(0, 160)}`}`;
}
async function replayFindings(manifest, run, inputs, aliases, hasFixture, unproven) {
  const findings = [];
  const account = aliases[0];
  const name = manifest.plugin.name;
  const sessionID = await run.session([{ action: "*", resource: "*", effect: "allow" }]);
  for (const [method, item] of Object.entries(manifest.methods)) {
    if (item.commits === void 0 || method.startsWith("mcp:") || item.effect === "deny") continue;
    const planMethod = item.commits;
    const planInput = {
      ...inputs[planMethod] ?? {},
      ...account !== void 0 && manifest.methods[planMethod]?.accounts !== "none" && inputs[planMethod]?.["account"] === void 0 ? { account } : {}
    };
    const planned = await run.invokeTool(`${name}.${planMethod}`, planInput, { sessionID, codemode: true, askProbe: "approval" });
    const planId = planIdOf2(planned);
    if (planId === void 0) {
      const message = `${method} commits ${planMethod}, whose tool-door plan ${callFailure(planned)}, so the commit's positive operation is unproven`;
      if (!hasFixture && isUnprovenPlanFailure(planned)) {
        recordUnproven(unproven, { id: "T1.replay-safe", path: `capabilities.methods.${method}`, reason: message });
        findings.push(
          warning("T1.replay-safe", message, {
            path: `capabilities.methods.${method}`,
            fix: "Pass a trusted syntheticProviderFixture with valid synthetic inputs for the planning method."
          })
        );
      } else {
        findings.push(
          error("T1.replay-safe", message, {
            path: `capabilities.methods.${method}`,
            fix: "Give fixtures/conformance.json rpc.inputs (or the trusted syntheticProviderFixture inputs) valid synthetic input for the planning method, and make it answer a planId."
          })
        );
      }
      continue;
    }
    const first = await run.invokeTool(`${name}.${method}`, { planId }, { sessionID, codemode: true, askProbe: "approval" });
    if (!first.ok) {
      const message = `${method} could not commit a valid plan under an allow rule (${callFailure(first)}), so its positive operation is unproven`;
      if (!hasFixture && isUnprovenCode2(first)) {
        recordUnproven(unproven, { id: "T1.replay-safe", path: `capabilities.methods.${method}`, reason: message });
        findings.push(
          warning("T1.replay-safe", message, {
            path: `capabilities.methods.${method}`,
            fix: "Pass a trusted syntheticProviderFixture with valid synthetic inputs so the commit succeeds under an allowed session."
          })
        );
      } else {
        findings.push(
          error("T1.replay-safe", message, {
            path: `capabilities.methods.${method}`,
            fix: "Give fixtures/conformance.json (or the trusted syntheticProviderFixture) valid synthetic inputs and make the commit succeed under an allowed session."
          })
        );
      }
      continue;
    }
    const second = await run.invokeTool(`${name}.${method}`, { planId }, { sessionID, codemode: true, askProbe: "approval" });
    if (!second.ok || !sameJson2(first.output, second.output)) {
      findings.push(
        error(
          "T1.replay-safe",
          `${method} replayed with the same planId ${second.ok ? "returned a different answer" : `failed with ${second.code}`}`,
          {
            path: `capabilities.methods.${method}`,
            fix: "Register commit methods through contract.register so repeated planId commits return the first result idempotently."
          }
        )
      );
    }
  }
  return findings;
}
async function rpcFindings(manifest, run, inputs, aliases, hasFixture, unproven) {
  const name = manifest.plugin.name;
  const nonRead = Object.entries(manifest.methods).filter(([method, item]) => !method.startsWith("mcp:") && (isMutatingMethod(item) || item.effect === "deny"));
  if (nonRead.length === 0) return [];
  if (run.rpc === void 0) {
    return nonRead.map(
      ([method, item]) => error("T1.rpc-confirmation", `${method} is class ${item.class}${item.commits === void 0 ? "" : " and a commit"} and the plugin registers no RPC door, so confirmation refusal is unproven`, {
        path: `capabilities.methods.${method}`,
        fix: "Register every method through contract.register so the RPC door exists and enforces confirmation."
      })
    );
  }
  const findings = [];
  const rules = [{ action: "*", resource: "*", effect: "allow" }];
  const account = aliases[0];
  for (const [method, item] of nonRead) {
    const kind = item.commits !== void 0 ? "a commit" : `class ${item.class}`;
    let input = { ...inputs[method] ?? {} };
    if (item.commits !== void 0) {
      const planMethod = item.commits;
      const planItem = manifest.methods[planMethod];
      const planInput = {
        ...inputs[planMethod] ?? {},
        ...account !== void 0 && planItem?.accounts !== "none" && inputs[planMethod]?.["account"] === void 0 ? { account } : {}
      };
      const planned = await run.call(planMethod, planInput, { rules, askProbe: "approval" });
      const planId = planIdOf2(planned);
      if (planId === void 0) {
        const message = `${method} commits ${planMethod}, whose RPC plan ${callFailure(planned)}; without a valid planId the confirmation refusal is unproven`;
        if (!hasFixture && isUnprovenPlanFailure(planned)) {
          recordUnproven(unproven, { id: "T1.rpc-confirmation", path: `capabilities.methods.${method}`, reason: message });
          findings.push(
            warning("T1.rpc-confirmation", message, {
              path: `capabilities.methods.${method}`,
              fix: "Pass a trusted syntheticProviderFixture with valid synthetic input for the planning method."
            })
          );
        } else {
          findings.push(
            error("T1.rpc-confirmation", message, {
              path: `capabilities.methods.${method}`,
              fix: "Supply valid synthetic input for the planning method in fixtures/conformance.json rpc.inputs (or the trusted syntheticProviderFixture), and make the plan answer a non-empty planId."
            })
          );
        }
        continue;
      }
      const plannedMethod = planned.ok && planned.output !== null && typeof planned.output === "object" ? planned.output.method : void 0;
      if (plannedMethod !== method) {
        findings.push(
          error("T1.rpc-confirmation", `${method} commits ${planMethod}, whose RPC plan names ${JSON.stringify(plannedMethod)} instead of ${method}`, {
            path: `capabilities.methods.${method}`,
            fix: `Make ${planMethod} answer method: "${method}".`
          })
        );
        continue;
      }
      input = { planId };
    } else {
      if (account !== void 0 && item.accounts === "optional" && input["account"] === void 0) input = { ...input, account };
      if (item.effect !== "deny") {
        const positive = await run.invokeTool(`${name}.${method}`, input, { rules, codemode: true, askProbe: "approval" });
        if (!positive.ok) {
          const message = `${method} is ${kind}, and its positive tool call with the synthetic input failed (${callFailure(positive)}), so the confirmation refusal is unproven`;
          if (!hasFixture && isUnprovenCode2(positive)) {
            recordUnproven(unproven, { id: "T1.rpc-confirmation", path: `capabilities.methods.${method}`, reason: message });
            findings.push(
              warning("T1.rpc-confirmation", message, {
                path: `capabilities.methods.${method}`,
                fix: "Pass a trusted syntheticProviderFixture with valid synthetic input and accounts for every mutating method."
              })
            );
          } else {
            findings.push(
              error("T1.rpc-confirmation", message, {
                path: `capabilities.methods.${method}`,
                fix: "Give fixtures/conformance.json rpc.inputs (or the trusted syntheticProviderFixture inputs) valid synthetic input and accounts for every mutating method."
              })
            );
          }
          continue;
        }
      }
    }
    const answer = await run.call(method, input, { rules, askProbe: "refusal" });
    if (answer.ok || answer.code !== "PERMISSION_DENIED") {
      findings.push(error("T1.rpc-confirmation", `${method} is ${kind} and its RPC call ran with an allow rule and no grant${answer.ok ? "" : ` (${answer.code})`}`, { path: `capabilities.methods.${method}`, fix: "Refuse a mutating or commit method over RPC unless an ask was answered or a valid action grant verifies (contract \xA78), independent of its class label." }));
    }
  }
  return findings;
}
function grantAliasCandidates(manifest) {
  const candidates = [];
  for (const source of manifest.sources) {
    for (const operation of source.operations ?? []) {
      if (operation.includes(".")) continue;
      const effect = (manifest.methods[`mcp:${operation}`] ?? manifest.methods["mcp:*"])?.effect;
      if (effect === "deny") continue;
      candidates.push({ source, operation, asks: effect === "ask" });
    }
  }
  return candidates.sort((left, right) => Number(left.asks) - Number(right.asks));
}
function grantAliasApplies(manifest, aliases) {
  return aliases.length >= 2 && Object.keys(manifest.methods).some((method) => method.startsWith("mcp:")) && grantAliasCandidates(manifest).length > 0;
}
var GRANT_ASSERT_TIMEOUT_MS = 1500;
async function assertWithin(run, input) {
  let timer;
  const late = new Promise((resolve5) => {
    timer = setTimeout(() => resolve5({ ok: false, code: "TIMEOUT", message: `the host did not answer the assert for ${input.action} within ${GRANT_ASSERT_TIMEOUT_MS} ms` }), GRANT_ASSERT_TIMEOUT_MS);
  });
  const asked = Promise.resolve(run.assert(input)).catch(() => ({ ok: false, code: "UNAVAILABLE", message: "the host's assert threw instead of answering; a host failure is reported as UNAVAILABLE" }));
  try {
    return await Promise.race([asked, late]);
  } finally {
    if (timer !== void 0) clearTimeout(timer);
  }
}
async function grantAliasFindings(manifest, run, aliases, hasFixture = false, unproven = []) {
  if (!grantAliasApplies(manifest, aliases)) return [];
  const chosen = grantAliasCandidates(manifest)[0];
  const first = aliases[0];
  const second = aliases[1];
  if (chosen === void 0 || first === void 0 || second === void 0) return [];
  const { source, operation, asks } = chosen;
  const works = serverOf(manifest.plugin.name, first, aliases);
  const other = serverOf(manifest.plugin.name, second, aliases);
  if (!works.ok || !other.ok) return [];
  const fenced = sessionRules(source, { source: source.id, account: first }, aliases);
  if (!fenced.ok) {
    return [error("T1.grant-alias", `a grant for ${first} could not compile to session rules: ${fenced.problems.join("; ")}`, { path: `capabilities.sources.${source.id}`, fix: "Declare an operation that derives a fenced rule for each alias." })];
  }
  const allowed = toolAction(works.value, operation);
  const denied = toolAction(other.value, operation);
  const sessionID = await run.session(fenced.value);
  const findings = [];
  const own = await assertWithin(run, { sessionID, action: allowed, resources: ["*"] });
  if (!own.ok) {
    if (!hasFixture && asks && own.code === "PERMISSION_DENIED" && /denied this ask/i.test(own.message)) {
      const message = `a grant for ${first} could not prove its own effect: ask tool ${allowed} without an approved syntheticProviderFixture ask`;
      recordUnproven(unproven, { id: "T1.grant-alias", path: `capabilities.sources.${source.id}`, reason: message });
      findings.push(
        warning("T1.grant-alias", message, {
          path: `capabilities.sources.${source.id}`,
          fix: "Pass a trusted syntheticProviderFixture approving the ask to prove the grant allows its own forced-ask tool."
        })
      );
    } else {
      findings.push(
        error("T1.grant-alias", `a grant for ${first} does not allow its own tool ${allowed} (${own.code}: ${own.message})`, {
          path: `capabilities.sources.${source.id}`,
          fix: "Derive the fenced rule from operationRule, so the granted alias's MCP tool is allowed."
        })
      );
    }
  }
  const crossed = await assertWithin(run, { sessionID, action: denied, resources: ["*"] });
  if (crossed.ok) {
    findings.push(
      error("T1.grant-alias", `a grant for ${first} allows ${second}'s tool ${denied}, so one alias can reach another alias's tools`, {
        path: `capabilities.sources.${source.id}`,
        fix: "Compile the grant to the granted alias's server only, never to a wildcard that matches another alias."
      })
    );
  } else if (crossed.code !== "PERMISSION_DENIED") {
    findings.push(
      error("T1.grant-alias", `a grant for ${first} does not deny ${second}'s tool ${denied} with PERMISSION_DENIED: the host answered ${crossed.code} (${crossed.message})`, {
        path: `capabilities.sources.${source.id}`,
        fix: "Compile the grant to a deny for every other alias's server, so the other alias's tool is refused, not asked."
      })
    );
  }
  return findings;
}
async function accountFindings3(manifest, run, aliases, inputs, preferred, cursor, hasFixture = false, unproven = []) {
  if (manifest.accounts === void 0 || aliases.length < 2) return [];
  const method = preferred !== void 0 && manifest.methods[preferred]?.accounts === "optional" ? preferred : Object.keys(manifest.methods).find((name) => manifest.methods[name]?.accounts === "optional" && !name.startsWith("mcp:"));
  if (method === void 0) return [];
  const findings = [];
  const base = inputs[method] ?? {};
  const missing = await run.call(method, base, {});
  if (missing.ok || missing.code !== "ACCOUNT_REQUIRED") findings.push(error("T1.accounts", `${method} with two aliases and no account answered ${missing.ok ? "a result" : missing.code}, not ACCOUNT_REQUIRED`, { path: `capabilities.methods.${method}.accounts` }));
  const unknown = await run.call(method, { ...base, account: "nobodyhere" }, {});
  if (unknown.ok || unknown.code !== "ACCOUNT_UNKNOWN") findings.push(error("T1.accounts", `${method} with the unknown alias nobodyhere answered ${unknown.ok ? "a result" : unknown.code}, not ACCOUNT_UNKNOWN`, { path: `capabilities.methods.${method}.accounts` }));
  for (const alias of aliases) {
    const positive = await run.call(method, { ...base, account: alias }, { rules: [{ action: "*", resource: "*", effect: "allow" }], askProbe: "approval" });
    if (!positive.ok) {
      const message = `${method} positive account probe for ${alias} answered ${positive.code}: ${positive.message.slice(0, 160)}`;
      if (!hasFixture && isUnprovenCode2(positive)) {
        recordUnproven(unproven, { id: "T1.accounts", path: `capabilities.methods.${method}.accounts`, reason: message });
        findings.push(warning("T1.accounts", message, { path: `capabilities.methods.${method}.accounts`, fix: "Pass a trusted syntheticProviderFixture supplying each alias's profile/credential and valid synthetic input." }));
      } else {
        findings.push(error("T1.accounts", message, { path: `capabilities.methods.${method}.accounts`, fix: "Supply each alias's profile/credential and a valid synthetic input so the account probe succeeds." }));
      }
    }
  }
  const cursorMethod = typeof cursor?.method === "string" && manifest.methods[cursor.method] !== void 0 ? cursor.method : method === "events_list" ? method : void 0;
  const first = typeof cursor?.account === "string" && aliases.includes(cursor.account) ? cursor.account : aliases[0];
  const second = typeof cursor?.other === "string" && aliases.includes(cursor.other) ? cursor.other : aliases[1];
  if (cursorMethod !== void 0 && first !== void 0 && second !== void 0 && first !== second) {
    const issued = await run.call(cursorMethod, { ...inputs[cursorMethod] ?? {}, account: first }, {});
    const token = issued.ok && issued.output !== null && typeof issued.output === "object" ? issued.output.cursor : void 0;
    if (typeof token === "string") {
      const crossed = await run.call(cursorMethod, { ...inputs[cursorMethod] ?? {}, account: second, cursor: token }, {});
      if (crossed.ok || crossed.code !== "CURSOR_INVALID") findings.push(error("T1.accounts", `${first}'s cursor read under ${second} answered ${crossed.ok ? "a page" : crossed.code}, not CURSOR_INVALID`, { path: `capabilities.methods.${cursorMethod}.accounts` }));
    }
  }
  return findings;
}

// node_modules/acorn/dist/acorn.mjs
var astralIdentifierCodes = [509, 0, 227, 0, 150, 4, 294, 9, 1368, 2, 2, 1, 6, 3, 41, 2, 5, 0, 166, 1, 574, 3, 9, 9, 7, 9, 32, 4, 318, 1, 80, 3, 71, 10, 50, 3, 123, 2, 54, 14, 32, 10, 3, 1, 11, 3, 46, 10, 8, 0, 46, 9, 7, 2, 37, 13, 2, 9, 6, 1, 45, 0, 13, 2, 49, 13, 9, 3, 2, 11, 83, 11, 7, 0, 3, 0, 158, 11, 6, 9, 7, 3, 56, 1, 2, 6, 3, 1, 3, 2, 10, 0, 11, 1, 3, 6, 4, 4, 68, 8, 2, 0, 3, 0, 2, 3, 2, 4, 2, 0, 15, 1, 83, 17, 10, 9, 5, 0, 82, 19, 13, 9, 214, 6, 3, 8, 28, 1, 83, 16, 16, 9, 82, 12, 9, 9, 7, 19, 58, 14, 5, 9, 243, 14, 166, 9, 71, 5, 2, 1, 3, 3, 2, 0, 2, 1, 13, 9, 120, 6, 3, 6, 4, 0, 29, 9, 41, 6, 2, 3, 9, 0, 10, 10, 47, 15, 343, 9, 54, 7, 2, 7, 17, 9, 57, 21, 2, 13, 123, 5, 4, 0, 2, 1, 2, 6, 2, 0, 9, 9, 49, 4, 2, 1, 2, 4, 9, 9, 330, 3, 10, 1, 2, 0, 49, 6, 4, 4, 14, 10, 5350, 0, 7, 14, 11465, 27, 2343, 9, 87, 9, 39, 4, 60, 6, 26, 9, 535, 9, 470, 0, 2, 54, 8, 3, 82, 0, 12, 1, 19628, 1, 4178, 9, 519, 45, 3, 22, 543, 4, 4, 5, 9, 7, 3, 6, 31, 3, 149, 2, 1418, 49, 513, 54, 5, 49, 9, 0, 15, 0, 23, 4, 2, 14, 1361, 6, 2, 16, 3, 6, 2, 1, 2, 4, 101, 0, 161, 6, 10, 9, 357, 0, 62, 13, 499, 13, 245, 1, 2, 9, 726, 6, 110, 6, 6, 9, 4759, 9, 787719, 239];
var astralIdentifierStartCodes = [0, 11, 2, 25, 2, 18, 2, 1, 2, 14, 3, 13, 35, 122, 70, 52, 268, 28, 4, 48, 48, 31, 14, 29, 6, 37, 11, 29, 3, 35, 5, 7, 2, 4, 43, 157, 19, 35, 5, 35, 5, 39, 9, 51, 13, 10, 2, 14, 2, 6, 2, 1, 2, 10, 2, 14, 2, 6, 2, 1, 4, 51, 13, 310, 10, 21, 11, 7, 25, 5, 2, 41, 2, 8, 70, 5, 3, 0, 2, 43, 2, 1, 4, 0, 3, 22, 11, 22, 10, 30, 66, 18, 2, 1, 11, 21, 11, 25, 71, 55, 7, 1, 65, 0, 16, 3, 2, 2, 2, 28, 43, 28, 4, 28, 36, 7, 2, 27, 28, 53, 11, 21, 11, 18, 14, 17, 111, 72, 56, 50, 14, 50, 14, 35, 39, 27, 10, 22, 251, 41, 7, 1, 17, 2, 60, 28, 11, 0, 9, 21, 43, 17, 47, 20, 28, 22, 13, 52, 58, 1, 3, 0, 14, 44, 33, 24, 27, 35, 30, 0, 3, 0, 9, 34, 4, 0, 13, 47, 15, 3, 22, 0, 2, 0, 36, 17, 2, 24, 20, 1, 64, 6, 2, 0, 2, 3, 2, 14, 2, 9, 8, 46, 39, 7, 3, 1, 3, 21, 2, 6, 2, 1, 2, 4, 4, 0, 19, 0, 13, 4, 31, 9, 2, 0, 3, 0, 2, 37, 2, 0, 26, 0, 2, 0, 45, 52, 19, 3, 21, 2, 31, 47, 21, 1, 2, 0, 185, 46, 42, 3, 37, 47, 21, 0, 60, 42, 14, 0, 72, 26, 38, 6, 186, 43, 117, 63, 32, 7, 3, 0, 3, 7, 2, 1, 2, 23, 16, 0, 2, 0, 95, 7, 3, 38, 17, 0, 2, 0, 29, 0, 11, 39, 8, 0, 22, 0, 12, 45, 20, 0, 19, 72, 200, 32, 32, 8, 2, 36, 18, 0, 50, 29, 113, 6, 2, 1, 2, 37, 22, 0, 26, 5, 2, 1, 2, 31, 15, 0, 328, 18, 16, 0, 2, 12, 2, 33, 125, 0, 80, 921, 103, 110, 18, 195, 2637, 96, 16, 1071, 18, 5, 26, 3994, 6, 582, 6842, 29, 1763, 568, 8, 30, 18, 78, 18, 29, 19, 47, 17, 3, 32, 20, 6, 18, 433, 44, 212, 63, 129, 74, 6, 0, 67, 12, 65, 1, 2, 0, 29, 6135, 9, 1237, 42, 9, 8936, 3, 2, 6, 2, 1, 2, 290, 16, 0, 30, 2, 3, 0, 15, 3, 9, 395, 2309, 106, 6, 12, 4, 8, 8, 9, 5991, 84, 2, 70, 2, 1, 3, 0, 3, 1, 3, 3, 2, 11, 2, 0, 2, 6, 2, 64, 2, 3, 3, 7, 2, 6, 2, 27, 2, 3, 2, 4, 2, 0, 4, 6, 2, 339, 3, 24, 2, 24, 2, 30, 2, 24, 2, 30, 2, 24, 2, 30, 2, 24, 2, 30, 2, 24, 2, 7, 1845, 30, 7, 5, 262, 61, 147, 44, 11, 6, 17, 0, 322, 29, 19, 43, 485, 27, 229, 29, 3, 0, 496, 6, 2, 3, 2, 1, 2, 14, 2, 196, 60, 67, 8, 0, 1205, 3, 2, 26, 2, 1, 2, 0, 3, 0, 2, 9, 2, 3, 2, 0, 2, 0, 7, 0, 5, 0, 2, 0, 2, 0, 2, 2, 2, 1, 2, 0, 3, 0, 2, 0, 2, 0, 2, 0, 2, 0, 2, 1, 2, 0, 3, 3, 2, 6, 2, 3, 2, 3, 2, 0, 2, 9, 2, 16, 6, 2, 2, 4, 2, 16, 4421, 42719, 33, 4153, 7, 221, 3, 5761, 15, 7472, 16, 621, 2467, 541, 1507, 4938, 6, 4191];
var nonASCIIidentifierChars = "\u200C\u200D\xB7\u0300-\u036F\u0387\u0483-\u0487\u0591-\u05BD\u05BF\u05C1\u05C2\u05C4\u05C5\u05C7\u0610-\u061A\u064B-\u0669\u0670\u06D6-\u06DC\u06DF-\u06E4\u06E7\u06E8\u06EA-\u06ED\u06F0-\u06F9\u0711\u0730-\u074A\u07A6-\u07B0\u07C0-\u07C9\u07EB-\u07F3\u07FD\u0816-\u0819\u081B-\u0823\u0825-\u0827\u0829-\u082D\u0859-\u085B\u0897-\u089F\u08CA-\u08E1\u08E3-\u0903\u093A-\u093C\u093E-\u094F\u0951-\u0957\u0962\u0963\u0966-\u096F\u0981-\u0983\u09BC\u09BE-\u09C4\u09C7\u09C8\u09CB-\u09CD\u09D7\u09E2\u09E3\u09E6-\u09EF\u09FE\u0A01-\u0A03\u0A3C\u0A3E-\u0A42\u0A47\u0A48\u0A4B-\u0A4D\u0A51\u0A66-\u0A71\u0A75\u0A81-\u0A83\u0ABC\u0ABE-\u0AC5\u0AC7-\u0AC9\u0ACB-\u0ACD\u0AE2\u0AE3\u0AE6-\u0AEF\u0AFA-\u0AFF\u0B01-\u0B03\u0B3C\u0B3E-\u0B44\u0B47\u0B48\u0B4B-\u0B4D\u0B55-\u0B57\u0B62\u0B63\u0B66-\u0B6F\u0B82\u0BBE-\u0BC2\u0BC6-\u0BC8\u0BCA-\u0BCD\u0BD7\u0BE6-\u0BEF\u0C00-\u0C04\u0C3C\u0C3E-\u0C44\u0C46-\u0C48\u0C4A-\u0C4D\u0C55\u0C56\u0C62\u0C63\u0C66-\u0C6F\u0C81-\u0C83\u0CBC\u0CBE-\u0CC4\u0CC6-\u0CC8\u0CCA-\u0CCD\u0CD5\u0CD6\u0CE2\u0CE3\u0CE6-\u0CEF\u0CF3\u0D00-\u0D03\u0D3B\u0D3C\u0D3E-\u0D44\u0D46-\u0D48\u0D4A-\u0D4D\u0D57\u0D62\u0D63\u0D66-\u0D6F\u0D81-\u0D83\u0DCA\u0DCF-\u0DD4\u0DD6\u0DD8-\u0DDF\u0DE6-\u0DEF\u0DF2\u0DF3\u0E31\u0E34-\u0E3A\u0E47-\u0E4E\u0E50-\u0E59\u0EB1\u0EB4-\u0EBC\u0EC8-\u0ECE\u0ED0-\u0ED9\u0F18\u0F19\u0F20-\u0F29\u0F35\u0F37\u0F39\u0F3E\u0F3F\u0F71-\u0F84\u0F86\u0F87\u0F8D-\u0F97\u0F99-\u0FBC\u0FC6\u102B-\u103E\u1040-\u1049\u1056-\u1059\u105E-\u1060\u1062-\u1064\u1067-\u106D\u1071-\u1074\u1082-\u108D\u108F-\u109D\u135D-\u135F\u1369-\u1371\u1712-\u1715\u1732-\u1734\u1752\u1753\u1772\u1773\u17B4-\u17D3\u17DD\u17E0-\u17E9\u180B-\u180D\u180F-\u1819\u18A9\u1920-\u192B\u1930-\u193B\u1946-\u194F\u19D0-\u19DA\u1A17-\u1A1B\u1A55-\u1A5E\u1A60-\u1A7C\u1A7F-\u1A89\u1A90-\u1A99\u1AB0-\u1ABD\u1ABF-\u1ACE\u1B00-\u1B04\u1B34-\u1B44\u1B50-\u1B59\u1B6B-\u1B73\u1B80-\u1B82\u1BA1-\u1BAD\u1BB0-\u1BB9\u1BE6-\u1BF3\u1C24-\u1C37\u1C40-\u1C49\u1C50-\u1C59\u1CD0-\u1CD2\u1CD4-\u1CE8\u1CED\u1CF4\u1CF7-\u1CF9\u1DC0-\u1DFF\u200C\u200D\u203F\u2040\u2054\u20D0-\u20DC\u20E1\u20E5-\u20F0\u2CEF-\u2CF1\u2D7F\u2DE0-\u2DFF\u302A-\u302F\u3099\u309A\u30FB\uA620-\uA629\uA66F\uA674-\uA67D\uA69E\uA69F\uA6F0\uA6F1\uA802\uA806\uA80B\uA823-\uA827\uA82C\uA880\uA881\uA8B4-\uA8C5\uA8D0-\uA8D9\uA8E0-\uA8F1\uA8FF-\uA909\uA926-\uA92D\uA947-\uA953\uA980-\uA983\uA9B3-\uA9C0\uA9D0-\uA9D9\uA9E5\uA9F0-\uA9F9\uAA29-\uAA36\uAA43\uAA4C\uAA4D\uAA50-\uAA59\uAA7B-\uAA7D\uAAB0\uAAB2-\uAAB4\uAAB7\uAAB8\uAABE\uAABF\uAAC1\uAAEB-\uAAEF\uAAF5\uAAF6\uABE3-\uABEA\uABEC\uABED\uABF0-\uABF9\uFB1E\uFE00-\uFE0F\uFE20-\uFE2F\uFE33\uFE34\uFE4D-\uFE4F\uFF10-\uFF19\uFF3F\uFF65";
var nonASCIIidentifierStartChars = "\xAA\xB5\xBA\xC0-\xD6\xD8-\xF6\xF8-\u02C1\u02C6-\u02D1\u02E0-\u02E4\u02EC\u02EE\u0370-\u0374\u0376\u0377\u037A-\u037D\u037F\u0386\u0388-\u038A\u038C\u038E-\u03A1\u03A3-\u03F5\u03F7-\u0481\u048A-\u052F\u0531-\u0556\u0559\u0560-\u0588\u05D0-\u05EA\u05EF-\u05F2\u0620-\u064A\u066E\u066F\u0671-\u06D3\u06D5\u06E5\u06E6\u06EE\u06EF\u06FA-\u06FC\u06FF\u0710\u0712-\u072F\u074D-\u07A5\u07B1\u07CA-\u07EA\u07F4\u07F5\u07FA\u0800-\u0815\u081A\u0824\u0828\u0840-\u0858\u0860-\u086A\u0870-\u0887\u0889-\u088E\u08A0-\u08C9\u0904-\u0939\u093D\u0950\u0958-\u0961\u0971-\u0980\u0985-\u098C\u098F\u0990\u0993-\u09A8\u09AA-\u09B0\u09B2\u09B6-\u09B9\u09BD\u09CE\u09DC\u09DD\u09DF-\u09E1\u09F0\u09F1\u09FC\u0A05-\u0A0A\u0A0F\u0A10\u0A13-\u0A28\u0A2A-\u0A30\u0A32\u0A33\u0A35\u0A36\u0A38\u0A39\u0A59-\u0A5C\u0A5E\u0A72-\u0A74\u0A85-\u0A8D\u0A8F-\u0A91\u0A93-\u0AA8\u0AAA-\u0AB0\u0AB2\u0AB3\u0AB5-\u0AB9\u0ABD\u0AD0\u0AE0\u0AE1\u0AF9\u0B05-\u0B0C\u0B0F\u0B10\u0B13-\u0B28\u0B2A-\u0B30\u0B32\u0B33\u0B35-\u0B39\u0B3D\u0B5C\u0B5D\u0B5F-\u0B61\u0B71\u0B83\u0B85-\u0B8A\u0B8E-\u0B90\u0B92-\u0B95\u0B99\u0B9A\u0B9C\u0B9E\u0B9F\u0BA3\u0BA4\u0BA8-\u0BAA\u0BAE-\u0BB9\u0BD0\u0C05-\u0C0C\u0C0E-\u0C10\u0C12-\u0C28\u0C2A-\u0C39\u0C3D\u0C58-\u0C5A\u0C5D\u0C60\u0C61\u0C80\u0C85-\u0C8C\u0C8E-\u0C90\u0C92-\u0CA8\u0CAA-\u0CB3\u0CB5-\u0CB9\u0CBD\u0CDD\u0CDE\u0CE0\u0CE1\u0CF1\u0CF2\u0D04-\u0D0C\u0D0E-\u0D10\u0D12-\u0D3A\u0D3D\u0D4E\u0D54-\u0D56\u0D5F-\u0D61\u0D7A-\u0D7F\u0D85-\u0D96\u0D9A-\u0DB1\u0DB3-\u0DBB\u0DBD\u0DC0-\u0DC6\u0E01-\u0E30\u0E32\u0E33\u0E40-\u0E46\u0E81\u0E82\u0E84\u0E86-\u0E8A\u0E8C-\u0EA3\u0EA5\u0EA7-\u0EB0\u0EB2\u0EB3\u0EBD\u0EC0-\u0EC4\u0EC6\u0EDC-\u0EDF\u0F00\u0F40-\u0F47\u0F49-\u0F6C\u0F88-\u0F8C\u1000-\u102A\u103F\u1050-\u1055\u105A-\u105D\u1061\u1065\u1066\u106E-\u1070\u1075-\u1081\u108E\u10A0-\u10C5\u10C7\u10CD\u10D0-\u10FA\u10FC-\u1248\u124A-\u124D\u1250-\u1256\u1258\u125A-\u125D\u1260-\u1288\u128A-\u128D\u1290-\u12B0\u12B2-\u12B5\u12B8-\u12BE\u12C0\u12C2-\u12C5\u12C8-\u12D6\u12D8-\u1310\u1312-\u1315\u1318-\u135A\u1380-\u138F\u13A0-\u13F5\u13F8-\u13FD\u1401-\u166C\u166F-\u167F\u1681-\u169A\u16A0-\u16EA\u16EE-\u16F8\u1700-\u1711\u171F-\u1731\u1740-\u1751\u1760-\u176C\u176E-\u1770\u1780-\u17B3\u17D7\u17DC\u1820-\u1878\u1880-\u18A8\u18AA\u18B0-\u18F5\u1900-\u191E\u1950-\u196D\u1970-\u1974\u1980-\u19AB\u19B0-\u19C9\u1A00-\u1A16\u1A20-\u1A54\u1AA7\u1B05-\u1B33\u1B45-\u1B4C\u1B83-\u1BA0\u1BAE\u1BAF\u1BBA-\u1BE5\u1C00-\u1C23\u1C4D-\u1C4F\u1C5A-\u1C7D\u1C80-\u1C8A\u1C90-\u1CBA\u1CBD-\u1CBF\u1CE9-\u1CEC\u1CEE-\u1CF3\u1CF5\u1CF6\u1CFA\u1D00-\u1DBF\u1E00-\u1F15\u1F18-\u1F1D\u1F20-\u1F45\u1F48-\u1F4D\u1F50-\u1F57\u1F59\u1F5B\u1F5D\u1F5F-\u1F7D\u1F80-\u1FB4\u1FB6-\u1FBC\u1FBE\u1FC2-\u1FC4\u1FC6-\u1FCC\u1FD0-\u1FD3\u1FD6-\u1FDB\u1FE0-\u1FEC\u1FF2-\u1FF4\u1FF6-\u1FFC\u2071\u207F\u2090-\u209C\u2102\u2107\u210A-\u2113\u2115\u2118-\u211D\u2124\u2126\u2128\u212A-\u2139\u213C-\u213F\u2145-\u2149\u214E\u2160-\u2188\u2C00-\u2CE4\u2CEB-\u2CEE\u2CF2\u2CF3\u2D00-\u2D25\u2D27\u2D2D\u2D30-\u2D67\u2D6F\u2D80-\u2D96\u2DA0-\u2DA6\u2DA8-\u2DAE\u2DB0-\u2DB6\u2DB8-\u2DBE\u2DC0-\u2DC6\u2DC8-\u2DCE\u2DD0-\u2DD6\u2DD8-\u2DDE\u3005-\u3007\u3021-\u3029\u3031-\u3035\u3038-\u303C\u3041-\u3096\u309B-\u309F\u30A1-\u30FA\u30FC-\u30FF\u3105-\u312F\u3131-\u318E\u31A0-\u31BF\u31F0-\u31FF\u3400-\u4DBF\u4E00-\uA48C\uA4D0-\uA4FD\uA500-\uA60C\uA610-\uA61F\uA62A\uA62B\uA640-\uA66E\uA67F-\uA69D\uA6A0-\uA6EF\uA717-\uA71F\uA722-\uA788\uA78B-\uA7CD\uA7D0\uA7D1\uA7D3\uA7D5-\uA7DC\uA7F2-\uA801\uA803-\uA805\uA807-\uA80A\uA80C-\uA822\uA840-\uA873\uA882-\uA8B3\uA8F2-\uA8F7\uA8FB\uA8FD\uA8FE\uA90A-\uA925\uA930-\uA946\uA960-\uA97C\uA984-\uA9B2\uA9CF\uA9E0-\uA9E4\uA9E6-\uA9EF\uA9FA-\uA9FE\uAA00-\uAA28\uAA40-\uAA42\uAA44-\uAA4B\uAA60-\uAA76\uAA7A\uAA7E-\uAAAF\uAAB1\uAAB5\uAAB6\uAAB9-\uAABD\uAAC0\uAAC2\uAADB-\uAADD\uAAE0-\uAAEA\uAAF2-\uAAF4\uAB01-\uAB06\uAB09-\uAB0E\uAB11-\uAB16\uAB20-\uAB26\uAB28-\uAB2E\uAB30-\uAB5A\uAB5C-\uAB69\uAB70-\uABE2\uAC00-\uD7A3\uD7B0-\uD7C6\uD7CB-\uD7FB\uF900-\uFA6D\uFA70-\uFAD9\uFB00-\uFB06\uFB13-\uFB17\uFB1D\uFB1F-\uFB28\uFB2A-\uFB36\uFB38-\uFB3C\uFB3E\uFB40\uFB41\uFB43\uFB44\uFB46-\uFBB1\uFBD3-\uFD3D\uFD50-\uFD8F\uFD92-\uFDC7\uFDF0-\uFDFB\uFE70-\uFE74\uFE76-\uFEFC\uFF21-\uFF3A\uFF41-\uFF5A\uFF66-\uFFBE\uFFC2-\uFFC7\uFFCA-\uFFCF\uFFD2-\uFFD7\uFFDA-\uFFDC";
var reservedWords = {
  3: "abstract boolean byte char class double enum export extends final float goto implements import int interface long native package private protected public short static super synchronized throws transient volatile",
  5: "class enum extends super const export import",
  6: "enum",
  strict: "implements interface let package private protected public static yield",
  strictBind: "eval arguments"
};
var ecma5AndLessKeywords = "break case catch continue debugger default do else finally for function if return switch throw try var while with null true false instanceof typeof void delete new in this";
var keywords$1 = {
  5: ecma5AndLessKeywords,
  "5module": ecma5AndLessKeywords + " export import",
  6: ecma5AndLessKeywords + " const class extends export import super"
};
var keywordRelationalOperator = /^in(stanceof)?$/;
var nonASCIIidentifierStart = new RegExp("[" + nonASCIIidentifierStartChars + "]");
var nonASCIIidentifier = new RegExp("[" + nonASCIIidentifierStartChars + nonASCIIidentifierChars + "]");
function isInAstralSet(code, set) {
  var pos = 65536;
  for (var i2 = 0; i2 < set.length; i2 += 2) {
    pos += set[i2];
    if (pos > code) {
      return false;
    }
    pos += set[i2 + 1];
    if (pos >= code) {
      return true;
    }
  }
  return false;
}
function isIdentifierStart(code, astral) {
  if (code < 65) {
    return code === 36;
  }
  if (code < 91) {
    return true;
  }
  if (code < 97) {
    return code === 95;
  }
  if (code < 123) {
    return true;
  }
  if (code <= 65535) {
    return code >= 170 && nonASCIIidentifierStart.test(String.fromCharCode(code));
  }
  if (astral === false) {
    return false;
  }
  return isInAstralSet(code, astralIdentifierStartCodes);
}
function isIdentifierChar(code, astral) {
  if (code < 48) {
    return code === 36;
  }
  if (code < 58) {
    return true;
  }
  if (code < 65) {
    return false;
  }
  if (code < 91) {
    return true;
  }
  if (code < 97) {
    return code === 95;
  }
  if (code < 123) {
    return true;
  }
  if (code <= 65535) {
    return code >= 170 && nonASCIIidentifier.test(String.fromCharCode(code));
  }
  if (astral === false) {
    return false;
  }
  return isInAstralSet(code, astralIdentifierStartCodes) || isInAstralSet(code, astralIdentifierCodes);
}
var TokenType = function TokenType2(label, conf) {
  if (conf === void 0) conf = {};
  this.label = label;
  this.keyword = conf.keyword;
  this.beforeExpr = !!conf.beforeExpr;
  this.startsExpr = !!conf.startsExpr;
  this.isLoop = !!conf.isLoop;
  this.isAssign = !!conf.isAssign;
  this.prefix = !!conf.prefix;
  this.postfix = !!conf.postfix;
  this.binop = conf.binop || null;
  this.updateContext = null;
};
function binop(name, prec) {
  return new TokenType(name, { beforeExpr: true, binop: prec });
}
var beforeExpr = { beforeExpr: true };
var startsExpr = { startsExpr: true };
var keywords = {};
function kw(name, options) {
  if (options === void 0) options = {};
  options.keyword = name;
  return keywords[name] = new TokenType(name, options);
}
var types$1 = {
  num: new TokenType("num", startsExpr),
  regexp: new TokenType("regexp", startsExpr),
  string: new TokenType("string", startsExpr),
  name: new TokenType("name", startsExpr),
  privateId: new TokenType("privateId", startsExpr),
  eof: new TokenType("eof"),
  // Punctuation token types.
  bracketL: new TokenType("[", { beforeExpr: true, startsExpr: true }),
  bracketR: new TokenType("]"),
  braceL: new TokenType("{", { beforeExpr: true, startsExpr: true }),
  braceR: new TokenType("}"),
  parenL: new TokenType("(", { beforeExpr: true, startsExpr: true }),
  parenR: new TokenType(")"),
  comma: new TokenType(",", beforeExpr),
  semi: new TokenType(";", beforeExpr),
  colon: new TokenType(":", beforeExpr),
  dot: new TokenType("."),
  question: new TokenType("?", beforeExpr),
  questionDot: new TokenType("?."),
  arrow: new TokenType("=>", beforeExpr),
  template: new TokenType("template"),
  invalidTemplate: new TokenType("invalidTemplate"),
  ellipsis: new TokenType("...", beforeExpr),
  backQuote: new TokenType("`", startsExpr),
  dollarBraceL: new TokenType("${", { beforeExpr: true, startsExpr: true }),
  // Operators. These carry several kinds of properties to help the
  // parser use them properly (the presence of these properties is
  // what categorizes them as operators).
  //
  // `binop`, when present, specifies that this operator is a binary
  // operator, and will refer to its precedence.
  //
  // `prefix` and `postfix` mark the operator as a prefix or postfix
  // unary operator.
  //
  // `isAssign` marks all of `=`, `+=`, `-=` etcetera, which act as
  // binary operators with a very low precedence, that should result
  // in AssignmentExpression nodes.
  eq: new TokenType("=", { beforeExpr: true, isAssign: true }),
  assign: new TokenType("_=", { beforeExpr: true, isAssign: true }),
  incDec: new TokenType("++/--", { prefix: true, postfix: true, startsExpr: true }),
  prefix: new TokenType("!/~", { beforeExpr: true, prefix: true, startsExpr: true }),
  logicalOR: binop("||", 1),
  logicalAND: binop("&&", 2),
  bitwiseOR: binop("|", 3),
  bitwiseXOR: binop("^", 4),
  bitwiseAND: binop("&", 5),
  equality: binop("==/!=/===/!==", 6),
  relational: binop("</>/<=/>=", 7),
  bitShift: binop("<</>>/>>>", 8),
  plusMin: new TokenType("+/-", { beforeExpr: true, binop: 9, prefix: true, startsExpr: true }),
  modulo: binop("%", 10),
  star: binop("*", 10),
  slash: binop("/", 10),
  starstar: new TokenType("**", { beforeExpr: true }),
  coalesce: binop("??", 1),
  // Keyword token types.
  _break: kw("break"),
  _case: kw("case", beforeExpr),
  _catch: kw("catch"),
  _continue: kw("continue"),
  _debugger: kw("debugger"),
  _default: kw("default", beforeExpr),
  _do: kw("do", { isLoop: true, beforeExpr: true }),
  _else: kw("else", beforeExpr),
  _finally: kw("finally"),
  _for: kw("for", { isLoop: true }),
  _function: kw("function", startsExpr),
  _if: kw("if"),
  _return: kw("return", beforeExpr),
  _switch: kw("switch"),
  _throw: kw("throw", beforeExpr),
  _try: kw("try"),
  _var: kw("var"),
  _const: kw("const"),
  _while: kw("while", { isLoop: true }),
  _with: kw("with"),
  _new: kw("new", { beforeExpr: true, startsExpr: true }),
  _this: kw("this", startsExpr),
  _super: kw("super", startsExpr),
  _class: kw("class", startsExpr),
  _extends: kw("extends", beforeExpr),
  _export: kw("export"),
  _import: kw("import", startsExpr),
  _null: kw("null", startsExpr),
  _true: kw("true", startsExpr),
  _false: kw("false", startsExpr),
  _in: kw("in", { beforeExpr: true, binop: 7 }),
  _instanceof: kw("instanceof", { beforeExpr: true, binop: 7 }),
  _typeof: kw("typeof", { beforeExpr: true, prefix: true, startsExpr: true }),
  _void: kw("void", { beforeExpr: true, prefix: true, startsExpr: true }),
  _delete: kw("delete", { beforeExpr: true, prefix: true, startsExpr: true })
};
var lineBreak = /\r\n?|\n|\u2028|\u2029/;
var lineBreakG = new RegExp(lineBreak.source, "g");
function isNewLine(code) {
  return code === 10 || code === 13 || code === 8232 || code === 8233;
}
function nextLineBreak(code, from, end) {
  if (end === void 0) end = code.length;
  for (var i2 = from; i2 < end; i2++) {
    var next = code.charCodeAt(i2);
    if (isNewLine(next)) {
      return i2 < end - 1 && next === 13 && code.charCodeAt(i2 + 1) === 10 ? i2 + 2 : i2 + 1;
    }
  }
  return -1;
}
var nonASCIIwhitespace = /[\u1680\u2000-\u200a\u202f\u205f\u3000\ufeff]/;
var skipWhiteSpace = /(?:\s|\/\/.*|\/\*[^]*?\*\/)*/g;
var ref = Object.prototype;
var hasOwnProperty = ref.hasOwnProperty;
var toString = ref.toString;
var hasOwn = Object.hasOwn || (function(obj, propName) {
  return hasOwnProperty.call(obj, propName);
});
var isArray = Array.isArray || (function(obj) {
  return toString.call(obj) === "[object Array]";
});
var regexpCache = /* @__PURE__ */ Object.create(null);
function wordsRegexp(words) {
  return regexpCache[words] || (regexpCache[words] = new RegExp("^(?:" + words.replace(/ /g, "|") + ")$"));
}
function codePointToString(code) {
  if (code <= 65535) {
    return String.fromCharCode(code);
  }
  code -= 65536;
  return String.fromCharCode((code >> 10) + 55296, (code & 1023) + 56320);
}
var loneSurrogate = /(?:[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?:[^\uD800-\uDBFF]|^)[\uDC00-\uDFFF])/;
var Position = function Position2(line, col) {
  this.line = line;
  this.column = col;
};
Position.prototype.offset = function offset(n) {
  return new Position(this.line, this.column + n);
};
var SourceLocation = function SourceLocation2(p, start, end) {
  this.start = start;
  this.end = end;
  if (p.sourceFile !== null) {
    this.source = p.sourceFile;
  }
};
function getLineInfo(input, offset2) {
  for (var line = 1, cur = 0; ; ) {
    var nextBreak = nextLineBreak(input, cur, offset2);
    if (nextBreak < 0) {
      return new Position(line, offset2 - cur);
    }
    ++line;
    cur = nextBreak;
  }
}
var defaultOptions = {
  // `ecmaVersion` indicates the ECMAScript version to parse. Must be
  // either 3, 5, 6 (or 2015), 7 (2016), 8 (2017), 9 (2018), 10
  // (2019), 11 (2020), 12 (2021), 13 (2022), 14 (2023), or `"latest"`
  // (the latest version the library supports). This influences
  // support for strict mode, the set of reserved words, and support
  // for new syntax features.
  ecmaVersion: null,
  // `sourceType` indicates the mode the code should be parsed in.
  // Can be either `"script"` or `"module"`. This influences global
  // strict mode and parsing of `import` and `export` declarations.
  sourceType: "script",
  // `onInsertedSemicolon` can be a callback that will be called when
  // a semicolon is automatically inserted. It will be passed the
  // position of the inserted semicolon as an offset, and if
  // `locations` is enabled, it is given the location as a `{line,
  // column}` object as second argument.
  onInsertedSemicolon: null,
  // `onTrailingComma` is similar to `onInsertedSemicolon`, but for
  // trailing commas.
  onTrailingComma: null,
  // By default, reserved words are only enforced if ecmaVersion >= 5.
  // Set `allowReserved` to a boolean value to explicitly turn this on
  // an off. When this option has the value "never", reserved words
  // and keywords can also not be used as property names.
  allowReserved: null,
  // When enabled, a return at the top level is not considered an
  // error.
  allowReturnOutsideFunction: false,
  // When enabled, import/export statements are not constrained to
  // appearing at the top of the program, and an import.meta expression
  // in a script isn't considered an error.
  allowImportExportEverywhere: false,
  // By default, await identifiers are allowed to appear at the top-level scope only if ecmaVersion >= 2022.
  // When enabled, await identifiers are allowed to appear at the top-level scope,
  // but they are still not allowed in non-async functions.
  allowAwaitOutsideFunction: null,
  // When enabled, super identifiers are not constrained to
  // appearing in methods and do not raise an error when they appear elsewhere.
  allowSuperOutsideMethod: null,
  // When enabled, hashbang directive in the beginning of file is
  // allowed and treated as a line comment. Enabled by default when
  // `ecmaVersion` >= 2023.
  allowHashBang: false,
  // By default, the parser will verify that private properties are
  // only used in places where they are valid and have been declared.
  // Set this to false to turn such checks off.
  checkPrivateFields: true,
  // When `locations` is on, `loc` properties holding objects with
  // `start` and `end` properties in `{line, column}` form (with
  // line being 1-based and column 0-based) will be attached to the
  // nodes.
  locations: false,
  // A function can be passed as `onToken` option, which will
  // cause Acorn to call that function with object in the same
  // format as tokens returned from `tokenizer().getToken()`. Note
  // that you are not allowed to call the parser from the
  // callback—that will corrupt its internal state.
  onToken: null,
  // A function can be passed as `onComment` option, which will
  // cause Acorn to call that function with `(block, text, start,
  // end)` parameters whenever a comment is skipped. `block` is a
  // boolean indicating whether this is a block (`/* */`) comment,
  // `text` is the content of the comment, and `start` and `end` are
  // character offsets that denote the start and end of the comment.
  // When the `locations` option is on, two more parameters are
  // passed, the full `{line, column}` locations of the start and
  // end of the comments. Note that you are not allowed to call the
  // parser from the callback—that will corrupt its internal state.
  // When this option has an array as value, objects representing the
  // comments are pushed to it.
  onComment: null,
  // Nodes have their start and end characters offsets recorded in
  // `start` and `end` properties (directly on the node, rather than
  // the `loc` object, which holds line/column data. To also add a
  // [semi-standardized][range] `range` property holding a `[start,
  // end]` array with the same numbers, set the `ranges` option to
  // `true`.
  //
  // [range]: https://bugzilla.mozilla.org/show_bug.cgi?id=745678
  ranges: false,
  // It is possible to parse multiple files into a single AST by
  // passing the tree produced by parsing the first file as
  // `program` option in subsequent parses. This will add the
  // toplevel forms of the parsed file to the `Program` (top) node
  // of an existing parse tree.
  program: null,
  // When `locations` is on, you can pass this to record the source
  // file in every node's `loc` object.
  sourceFile: null,
  // This value, if given, is stored in every node, whether
  // `locations` is on or off.
  directSourceFile: null,
  // When enabled, parenthesized expressions are represented by
  // (non-standard) ParenthesizedExpression nodes
  preserveParens: false
};
var warnedAboutEcmaVersion = false;
function getOptions(opts) {
  var options = {};
  for (var opt in defaultOptions) {
    options[opt] = opts && hasOwn(opts, opt) ? opts[opt] : defaultOptions[opt];
  }
  if (options.ecmaVersion === "latest") {
    options.ecmaVersion = 1e8;
  } else if (options.ecmaVersion == null) {
    if (!warnedAboutEcmaVersion && typeof console === "object" && console.warn) {
      warnedAboutEcmaVersion = true;
      console.warn("Since Acorn 8.0.0, options.ecmaVersion is required.\nDefaulting to 2020, but this will stop working in the future.");
    }
    options.ecmaVersion = 11;
  } else if (options.ecmaVersion >= 2015) {
    options.ecmaVersion -= 2009;
  }
  if (options.allowReserved == null) {
    options.allowReserved = options.ecmaVersion < 5;
  }
  if (!opts || opts.allowHashBang == null) {
    options.allowHashBang = options.ecmaVersion >= 14;
  }
  if (isArray(options.onToken)) {
    var tokens = options.onToken;
    options.onToken = function(token) {
      return tokens.push(token);
    };
  }
  if (isArray(options.onComment)) {
    options.onComment = pushComment(options, options.onComment);
  }
  return options;
}
function pushComment(options, array) {
  return function(block2, text, start, end, startLoc, endLoc) {
    var comment = {
      type: block2 ? "Block" : "Line",
      value: text,
      start,
      end
    };
    if (options.locations) {
      comment.loc = new SourceLocation(this, startLoc, endLoc);
    }
    if (options.ranges) {
      comment.range = [start, end];
    }
    array.push(comment);
  };
}
var SCOPE_TOP = 1;
var SCOPE_FUNCTION = 2;
var SCOPE_ASYNC = 4;
var SCOPE_GENERATOR = 8;
var SCOPE_ARROW = 16;
var SCOPE_SIMPLE_CATCH = 32;
var SCOPE_SUPER = 64;
var SCOPE_DIRECT_SUPER = 128;
var SCOPE_CLASS_STATIC_BLOCK = 256;
var SCOPE_CLASS_FIELD_INIT = 512;
var SCOPE_VAR = SCOPE_TOP | SCOPE_FUNCTION | SCOPE_CLASS_STATIC_BLOCK;
function functionFlags(async, generator) {
  return SCOPE_FUNCTION | (async ? SCOPE_ASYNC : 0) | (generator ? SCOPE_GENERATOR : 0);
}
var BIND_NONE = 0;
var BIND_VAR = 1;
var BIND_LEXICAL = 2;
var BIND_FUNCTION = 3;
var BIND_SIMPLE_CATCH = 4;
var BIND_OUTSIDE = 5;
var Parser = function Parser2(options, input, startPos) {
  this.options = options = getOptions(options);
  this.sourceFile = options.sourceFile;
  this.keywords = wordsRegexp(keywords$1[options.ecmaVersion >= 6 ? 6 : options.sourceType === "module" ? "5module" : 5]);
  var reserved = "";
  if (options.allowReserved !== true) {
    reserved = reservedWords[options.ecmaVersion >= 6 ? 6 : options.ecmaVersion === 5 ? 5 : 3];
    if (options.sourceType === "module") {
      reserved += " await";
    }
  }
  this.reservedWords = wordsRegexp(reserved);
  var reservedStrict = (reserved ? reserved + " " : "") + reservedWords.strict;
  this.reservedWordsStrict = wordsRegexp(reservedStrict);
  this.reservedWordsStrictBind = wordsRegexp(reservedStrict + " " + reservedWords.strictBind);
  this.input = String(input);
  this.containsEsc = false;
  if (startPos) {
    this.pos = startPos;
    this.lineStart = this.input.lastIndexOf("\n", startPos - 1) + 1;
    this.curLine = this.input.slice(0, this.lineStart).split(lineBreak).length;
  } else {
    this.pos = this.lineStart = 0;
    this.curLine = 1;
  }
  this.type = types$1.eof;
  this.value = null;
  this.start = this.end = this.pos;
  this.startLoc = this.endLoc = this.curPosition();
  this.lastTokEndLoc = this.lastTokStartLoc = null;
  this.lastTokStart = this.lastTokEnd = this.pos;
  this.context = this.initialContext();
  this.exprAllowed = true;
  this.inModule = options.sourceType === "module";
  this.strict = this.inModule || this.strictDirective(this.pos);
  this.potentialArrowAt = -1;
  this.potentialArrowInForAwait = false;
  this.yieldPos = this.awaitPos = this.awaitIdentPos = 0;
  this.labels = [];
  this.undefinedExports = /* @__PURE__ */ Object.create(null);
  if (this.pos === 0 && options.allowHashBang && this.input.slice(0, 2) === "#!") {
    this.skipLineComment(2);
  }
  this.scopeStack = [];
  this.enterScope(SCOPE_TOP);
  this.regexpState = null;
  this.privateNameStack = [];
};
var prototypeAccessors = { inFunction: { configurable: true }, inGenerator: { configurable: true }, inAsync: { configurable: true }, canAwait: { configurable: true }, allowSuper: { configurable: true }, allowDirectSuper: { configurable: true }, treatFunctionsAsVar: { configurable: true }, allowNewDotTarget: { configurable: true }, inClassStaticBlock: { configurable: true } };
Parser.prototype.parse = function parse() {
  var node = this.options.program || this.startNode();
  this.nextToken();
  return this.parseTopLevel(node);
};
prototypeAccessors.inFunction.get = function() {
  return (this.currentVarScope().flags & SCOPE_FUNCTION) > 0;
};
prototypeAccessors.inGenerator.get = function() {
  return (this.currentVarScope().flags & SCOPE_GENERATOR) > 0;
};
prototypeAccessors.inAsync.get = function() {
  return (this.currentVarScope().flags & SCOPE_ASYNC) > 0;
};
prototypeAccessors.canAwait.get = function() {
  for (var i2 = this.scopeStack.length - 1; i2 >= 0; i2--) {
    var ref2 = this.scopeStack[i2];
    var flags = ref2.flags;
    if (flags & (SCOPE_CLASS_STATIC_BLOCK | SCOPE_CLASS_FIELD_INIT)) {
      return false;
    }
    if (flags & SCOPE_FUNCTION) {
      return (flags & SCOPE_ASYNC) > 0;
    }
  }
  return this.inModule && this.options.ecmaVersion >= 13 || this.options.allowAwaitOutsideFunction;
};
prototypeAccessors.allowSuper.get = function() {
  var ref2 = this.currentThisScope();
  var flags = ref2.flags;
  return (flags & SCOPE_SUPER) > 0 || this.options.allowSuperOutsideMethod;
};
prototypeAccessors.allowDirectSuper.get = function() {
  return (this.currentThisScope().flags & SCOPE_DIRECT_SUPER) > 0;
};
prototypeAccessors.treatFunctionsAsVar.get = function() {
  return this.treatFunctionsAsVarInScope(this.currentScope());
};
prototypeAccessors.allowNewDotTarget.get = function() {
  for (var i2 = this.scopeStack.length - 1; i2 >= 0; i2--) {
    var ref2 = this.scopeStack[i2];
    var flags = ref2.flags;
    if (flags & (SCOPE_CLASS_STATIC_BLOCK | SCOPE_CLASS_FIELD_INIT) || flags & SCOPE_FUNCTION && !(flags & SCOPE_ARROW)) {
      return true;
    }
  }
  return false;
};
prototypeAccessors.inClassStaticBlock.get = function() {
  return (this.currentVarScope().flags & SCOPE_CLASS_STATIC_BLOCK) > 0;
};
Parser.extend = function extend() {
  var plugins = [], len = arguments.length;
  while (len--) plugins[len] = arguments[len];
  var cls = this;
  for (var i2 = 0; i2 < plugins.length; i2++) {
    cls = plugins[i2](cls);
  }
  return cls;
};
Parser.parse = function parse2(input, options) {
  return new this(options, input).parse();
};
Parser.parseExpressionAt = function parseExpressionAt(input, pos, options) {
  var parser = new this(options, input, pos);
  parser.nextToken();
  return parser.parseExpression();
};
Parser.tokenizer = function tokenizer(input, options) {
  return new this(options, input);
};
Object.defineProperties(Parser.prototype, prototypeAccessors);
var pp$9 = Parser.prototype;
var literal = /^(?:'((?:\\[^]|[^'\\])*?)'|"((?:\\[^]|[^"\\])*?)")/;
pp$9.strictDirective = function(start) {
  if (this.options.ecmaVersion < 5) {
    return false;
  }
  for (; ; ) {
    skipWhiteSpace.lastIndex = start;
    start += skipWhiteSpace.exec(this.input)[0].length;
    var match = literal.exec(this.input.slice(start));
    if (!match) {
      return false;
    }
    if ((match[1] || match[2]) === "use strict") {
      skipWhiteSpace.lastIndex = start + match[0].length;
      var spaceAfter = skipWhiteSpace.exec(this.input), end = spaceAfter.index + spaceAfter[0].length;
      var next = this.input.charAt(end);
      return next === ";" || next === "}" || lineBreak.test(spaceAfter[0]) && !(/[(`.[+\-/*%<>=,?^&]/.test(next) || next === "!" && this.input.charAt(end + 1) === "=");
    }
    start += match[0].length;
    skipWhiteSpace.lastIndex = start;
    start += skipWhiteSpace.exec(this.input)[0].length;
    if (this.input[start] === ";") {
      start++;
    }
  }
};
pp$9.eat = function(type) {
  if (this.type === type) {
    this.next();
    return true;
  } else {
    return false;
  }
};
pp$9.isContextual = function(name) {
  return this.type === types$1.name && this.value === name && !this.containsEsc;
};
pp$9.eatContextual = function(name) {
  if (!this.isContextual(name)) {
    return false;
  }
  this.next();
  return true;
};
pp$9.expectContextual = function(name) {
  if (!this.eatContextual(name)) {
    this.unexpected();
  }
};
pp$9.canInsertSemicolon = function() {
  return this.type === types$1.eof || this.type === types$1.braceR || lineBreak.test(this.input.slice(this.lastTokEnd, this.start));
};
pp$9.insertSemicolon = function() {
  if (this.canInsertSemicolon()) {
    if (this.options.onInsertedSemicolon) {
      this.options.onInsertedSemicolon(this.lastTokEnd, this.lastTokEndLoc);
    }
    return true;
  }
};
pp$9.semicolon = function() {
  if (!this.eat(types$1.semi) && !this.insertSemicolon()) {
    this.unexpected();
  }
};
pp$9.afterTrailingComma = function(tokType, notNext) {
  if (this.type === tokType) {
    if (this.options.onTrailingComma) {
      this.options.onTrailingComma(this.lastTokStart, this.lastTokStartLoc);
    }
    if (!notNext) {
      this.next();
    }
    return true;
  }
};
pp$9.expect = function(type) {
  this.eat(type) || this.unexpected();
};
pp$9.unexpected = function(pos) {
  this.raise(pos != null ? pos : this.start, "Unexpected token");
};
var DestructuringErrors = function DestructuringErrors2() {
  this.shorthandAssign = this.trailingComma = this.parenthesizedAssign = this.parenthesizedBind = this.doubleProto = -1;
};
pp$9.checkPatternErrors = function(refDestructuringErrors, isAssign) {
  if (!refDestructuringErrors) {
    return;
  }
  if (refDestructuringErrors.trailingComma > -1) {
    this.raiseRecoverable(refDestructuringErrors.trailingComma, "Comma is not permitted after the rest element");
  }
  var parens = isAssign ? refDestructuringErrors.parenthesizedAssign : refDestructuringErrors.parenthesizedBind;
  if (parens > -1) {
    this.raiseRecoverable(parens, isAssign ? "Assigning to rvalue" : "Parenthesized pattern");
  }
};
pp$9.checkExpressionErrors = function(refDestructuringErrors, andThrow) {
  if (!refDestructuringErrors) {
    return false;
  }
  var shorthandAssign = refDestructuringErrors.shorthandAssign;
  var doubleProto = refDestructuringErrors.doubleProto;
  if (!andThrow) {
    return shorthandAssign >= 0 || doubleProto >= 0;
  }
  if (shorthandAssign >= 0) {
    this.raise(shorthandAssign, "Shorthand property assignments are valid only in destructuring patterns");
  }
  if (doubleProto >= 0) {
    this.raiseRecoverable(doubleProto, "Redefinition of __proto__ property");
  }
};
pp$9.checkYieldAwaitInDefaultParams = function() {
  if (this.yieldPos && (!this.awaitPos || this.yieldPos < this.awaitPos)) {
    this.raise(this.yieldPos, "Yield expression cannot be a default value");
  }
  if (this.awaitPos) {
    this.raise(this.awaitPos, "Await expression cannot be a default value");
  }
};
pp$9.isSimpleAssignTarget = function(expr) {
  if (expr.type === "ParenthesizedExpression") {
    return this.isSimpleAssignTarget(expr.expression);
  }
  return expr.type === "Identifier" || expr.type === "MemberExpression";
};
var pp$8 = Parser.prototype;
pp$8.parseTopLevel = function(node) {
  var exports = /* @__PURE__ */ Object.create(null);
  if (!node.body) {
    node.body = [];
  }
  while (this.type !== types$1.eof) {
    var stmt = this.parseStatement(null, true, exports);
    node.body.push(stmt);
  }
  if (this.inModule) {
    for (var i2 = 0, list3 = Object.keys(this.undefinedExports); i2 < list3.length; i2 += 1) {
      var name = list3[i2];
      this.raiseRecoverable(this.undefinedExports[name].start, "Export '" + name + "' is not defined");
    }
  }
  this.adaptDirectivePrologue(node.body);
  this.next();
  node.sourceType = this.options.sourceType;
  return this.finishNode(node, "Program");
};
var loopLabel = { kind: "loop" };
var switchLabel = { kind: "switch" };
pp$8.isLet = function(context) {
  if (this.options.ecmaVersion < 6 || !this.isContextual("let")) {
    return false;
  }
  skipWhiteSpace.lastIndex = this.pos;
  var skip = skipWhiteSpace.exec(this.input);
  var next = this.pos + skip[0].length, nextCh = this.input.charCodeAt(next);
  if (nextCh === 91 || nextCh === 92) {
    return true;
  }
  if (context) {
    return false;
  }
  if (nextCh === 123 || nextCh > 55295 && nextCh < 56320) {
    return true;
  }
  if (isIdentifierStart(nextCh, true)) {
    var pos = next + 1;
    while (isIdentifierChar(nextCh = this.input.charCodeAt(pos), true)) {
      ++pos;
    }
    if (nextCh === 92 || nextCh > 55295 && nextCh < 56320) {
      return true;
    }
    var ident = this.input.slice(next, pos);
    if (!keywordRelationalOperator.test(ident)) {
      return true;
    }
  }
  return false;
};
pp$8.isAsyncFunction = function() {
  if (this.options.ecmaVersion < 8 || !this.isContextual("async")) {
    return false;
  }
  skipWhiteSpace.lastIndex = this.pos;
  var skip = skipWhiteSpace.exec(this.input);
  var next = this.pos + skip[0].length, after;
  return !lineBreak.test(this.input.slice(this.pos, next)) && this.input.slice(next, next + 8) === "function" && (next + 8 === this.input.length || !(isIdentifierChar(after = this.input.charCodeAt(next + 8)) || after > 55295 && after < 56320));
};
pp$8.isUsingKeyword = function(isAwaitUsing, isFor) {
  if (this.options.ecmaVersion < 17 || !this.isContextual(isAwaitUsing ? "await" : "using")) {
    return false;
  }
  skipWhiteSpace.lastIndex = this.pos;
  var skip = skipWhiteSpace.exec(this.input);
  var next = this.pos + skip[0].length;
  if (lineBreak.test(this.input.slice(this.pos, next))) {
    return false;
  }
  if (isAwaitUsing) {
    var awaitEndPos = next + 5, after;
    if (this.input.slice(next, awaitEndPos) !== "using" || awaitEndPos === this.input.length || isIdentifierChar(after = this.input.charCodeAt(awaitEndPos)) || after > 55295 && after < 56320) {
      return false;
    }
    skipWhiteSpace.lastIndex = awaitEndPos;
    var skipAfterUsing = skipWhiteSpace.exec(this.input);
    if (skipAfterUsing && lineBreak.test(this.input.slice(awaitEndPos, awaitEndPos + skipAfterUsing[0].length))) {
      return false;
    }
  }
  if (isFor) {
    var ofEndPos = next + 2, after$1;
    if (this.input.slice(next, ofEndPos) === "of") {
      if (ofEndPos === this.input.length || !isIdentifierChar(after$1 = this.input.charCodeAt(ofEndPos)) && !(after$1 > 55295 && after$1 < 56320)) {
        return false;
      }
    }
  }
  var ch = this.input.charCodeAt(next);
  return isIdentifierStart(ch, true) || ch === 92;
};
pp$8.isAwaitUsing = function(isFor) {
  return this.isUsingKeyword(true, isFor);
};
pp$8.isUsing = function(isFor) {
  return this.isUsingKeyword(false, isFor);
};
pp$8.parseStatement = function(context, topLevel, exports) {
  var starttype = this.type, node = this.startNode(), kind;
  if (this.isLet(context)) {
    starttype = types$1._var;
    kind = "let";
  }
  switch (starttype) {
    case types$1._break:
    case types$1._continue:
      return this.parseBreakContinueStatement(node, starttype.keyword);
    case types$1._debugger:
      return this.parseDebuggerStatement(node);
    case types$1._do:
      return this.parseDoStatement(node);
    case types$1._for:
      return this.parseForStatement(node);
    case types$1._function:
      if (context && (this.strict || context !== "if" && context !== "label") && this.options.ecmaVersion >= 6) {
        this.unexpected();
      }
      return this.parseFunctionStatement(node, false, !context);
    case types$1._class:
      if (context) {
        this.unexpected();
      }
      return this.parseClass(node, true);
    case types$1._if:
      return this.parseIfStatement(node);
    case types$1._return:
      return this.parseReturnStatement(node);
    case types$1._switch:
      return this.parseSwitchStatement(node);
    case types$1._throw:
      return this.parseThrowStatement(node);
    case types$1._try:
      return this.parseTryStatement(node);
    case types$1._const:
    case types$1._var:
      kind = kind || this.value;
      if (context && kind !== "var") {
        this.unexpected();
      }
      return this.parseVarStatement(node, kind);
    case types$1._while:
      return this.parseWhileStatement(node);
    case types$1._with:
      return this.parseWithStatement(node);
    case types$1.braceL:
      return this.parseBlock(true, node);
    case types$1.semi:
      return this.parseEmptyStatement(node);
    case types$1._export:
    case types$1._import:
      if (this.options.ecmaVersion > 10 && starttype === types$1._import) {
        skipWhiteSpace.lastIndex = this.pos;
        var skip = skipWhiteSpace.exec(this.input);
        var next = this.pos + skip[0].length, nextCh = this.input.charCodeAt(next);
        if (nextCh === 40 || nextCh === 46) {
          return this.parseExpressionStatement(node, this.parseExpression());
        }
      }
      if (!this.options.allowImportExportEverywhere) {
        if (!topLevel) {
          this.raise(this.start, "'import' and 'export' may only appear at the top level");
        }
        if (!this.inModule) {
          this.raise(this.start, "'import' and 'export' may appear only with 'sourceType: module'");
        }
      }
      return starttype === types$1._import ? this.parseImport(node) : this.parseExport(node, exports);
    // If the statement does not start with a statement keyword or a
    // brace, it's an ExpressionStatement or LabeledStatement. We
    // simply start parsing an expression, and afterwards, if the
    // next token is a colon and the expression was a simple
    // Identifier node, we switch to interpreting it as a label.
    default:
      if (this.isAsyncFunction()) {
        if (context) {
          this.unexpected();
        }
        this.next();
        return this.parseFunctionStatement(node, true, !context);
      }
      var usingKind = this.isAwaitUsing(false) ? "await using" : this.isUsing(false) ? "using" : null;
      if (usingKind) {
        if (topLevel && this.options.sourceType === "script") {
          this.raise(this.start, "Using declaration cannot appear in the top level when source type is `script`");
        }
        if (usingKind === "await using") {
          if (!this.canAwait) {
            this.raise(this.start, "Await using cannot appear outside of async function");
          }
          this.next();
        }
        this.next();
        this.parseVar(node, false, usingKind);
        this.semicolon();
        return this.finishNode(node, "VariableDeclaration");
      }
      var maybeName = this.value, expr = this.parseExpression();
      if (starttype === types$1.name && expr.type === "Identifier" && this.eat(types$1.colon)) {
        return this.parseLabeledStatement(node, maybeName, expr, context);
      } else {
        return this.parseExpressionStatement(node, expr);
      }
  }
};
pp$8.parseBreakContinueStatement = function(node, keyword) {
  var isBreak = keyword === "break";
  this.next();
  if (this.eat(types$1.semi) || this.insertSemicolon()) {
    node.label = null;
  } else if (this.type !== types$1.name) {
    this.unexpected();
  } else {
    node.label = this.parseIdent();
    this.semicolon();
  }
  var i2 = 0;
  for (; i2 < this.labels.length; ++i2) {
    var lab = this.labels[i2];
    if (node.label == null || lab.name === node.label.name) {
      if (lab.kind != null && (isBreak || lab.kind === "loop")) {
        break;
      }
      if (node.label && isBreak) {
        break;
      }
    }
  }
  if (i2 === this.labels.length) {
    this.raise(node.start, "Unsyntactic " + keyword);
  }
  return this.finishNode(node, isBreak ? "BreakStatement" : "ContinueStatement");
};
pp$8.parseDebuggerStatement = function(node) {
  this.next();
  this.semicolon();
  return this.finishNode(node, "DebuggerStatement");
};
pp$8.parseDoStatement = function(node) {
  this.next();
  this.labels.push(loopLabel);
  node.body = this.parseStatement("do");
  this.labels.pop();
  this.expect(types$1._while);
  node.test = this.parseParenExpression();
  if (this.options.ecmaVersion >= 6) {
    this.eat(types$1.semi);
  } else {
    this.semicolon();
  }
  return this.finishNode(node, "DoWhileStatement");
};
pp$8.parseForStatement = function(node) {
  this.next();
  var awaitAt = this.options.ecmaVersion >= 9 && this.canAwait && this.eatContextual("await") ? this.lastTokStart : -1;
  this.labels.push(loopLabel);
  this.enterScope(0);
  this.expect(types$1.parenL);
  if (this.type === types$1.semi) {
    if (awaitAt > -1) {
      this.unexpected(awaitAt);
    }
    return this.parseFor(node, null);
  }
  var isLet = this.isLet();
  if (this.type === types$1._var || this.type === types$1._const || isLet) {
    var init$1 = this.startNode(), kind = isLet ? "let" : this.value;
    this.next();
    this.parseVar(init$1, true, kind);
    this.finishNode(init$1, "VariableDeclaration");
    return this.parseForAfterInit(node, init$1, awaitAt);
  }
  var startsWithLet = this.isContextual("let"), isForOf = false;
  var usingKind = this.isUsing(true) ? "using" : this.isAwaitUsing(true) ? "await using" : null;
  if (usingKind) {
    var init$2 = this.startNode();
    this.next();
    if (usingKind === "await using") {
      this.next();
    }
    this.parseVar(init$2, true, usingKind);
    this.finishNode(init$2, "VariableDeclaration");
    return this.parseForAfterInit(node, init$2, awaitAt);
  }
  var containsEsc = this.containsEsc;
  var refDestructuringErrors = new DestructuringErrors();
  var initPos = this.start;
  var init = awaitAt > -1 ? this.parseExprSubscripts(refDestructuringErrors, "await") : this.parseExpression(true, refDestructuringErrors);
  if (this.type === types$1._in || (isForOf = this.options.ecmaVersion >= 6 && this.isContextual("of"))) {
    if (awaitAt > -1) {
      if (this.type === types$1._in) {
        this.unexpected(awaitAt);
      }
      node.await = true;
    } else if (isForOf && this.options.ecmaVersion >= 8) {
      if (init.start === initPos && !containsEsc && init.type === "Identifier" && init.name === "async") {
        this.unexpected();
      } else if (this.options.ecmaVersion >= 9) {
        node.await = false;
      }
    }
    if (startsWithLet && isForOf) {
      this.raise(init.start, "The left-hand side of a for-of loop may not start with 'let'.");
    }
    this.toAssignable(init, false, refDestructuringErrors);
    this.checkLValPattern(init);
    return this.parseForIn(node, init);
  } else {
    this.checkExpressionErrors(refDestructuringErrors, true);
  }
  if (awaitAt > -1) {
    this.unexpected(awaitAt);
  }
  return this.parseFor(node, init);
};
pp$8.parseForAfterInit = function(node, init, awaitAt) {
  if ((this.type === types$1._in || this.options.ecmaVersion >= 6 && this.isContextual("of")) && init.declarations.length === 1) {
    if (this.options.ecmaVersion >= 9) {
      if (this.type === types$1._in) {
        if (awaitAt > -1) {
          this.unexpected(awaitAt);
        }
      } else {
        node.await = awaitAt > -1;
      }
    }
    return this.parseForIn(node, init);
  }
  if (awaitAt > -1) {
    this.unexpected(awaitAt);
  }
  return this.parseFor(node, init);
};
pp$8.parseFunctionStatement = function(node, isAsync, declarationPosition) {
  this.next();
  return this.parseFunction(node, FUNC_STATEMENT | (declarationPosition ? 0 : FUNC_HANGING_STATEMENT), false, isAsync);
};
pp$8.parseIfStatement = function(node) {
  this.next();
  node.test = this.parseParenExpression();
  node.consequent = this.parseStatement("if");
  node.alternate = this.eat(types$1._else) ? this.parseStatement("if") : null;
  return this.finishNode(node, "IfStatement");
};
pp$8.parseReturnStatement = function(node) {
  if (!this.inFunction && !this.options.allowReturnOutsideFunction) {
    this.raise(this.start, "'return' outside of function");
  }
  this.next();
  if (this.eat(types$1.semi) || this.insertSemicolon()) {
    node.argument = null;
  } else {
    node.argument = this.parseExpression();
    this.semicolon();
  }
  return this.finishNode(node, "ReturnStatement");
};
pp$8.parseSwitchStatement = function(node) {
  this.next();
  node.discriminant = this.parseParenExpression();
  node.cases = [];
  this.expect(types$1.braceL);
  this.labels.push(switchLabel);
  this.enterScope(0);
  var cur;
  for (var sawDefault = false; this.type !== types$1.braceR; ) {
    if (this.type === types$1._case || this.type === types$1._default) {
      var isCase = this.type === types$1._case;
      if (cur) {
        this.finishNode(cur, "SwitchCase");
      }
      node.cases.push(cur = this.startNode());
      cur.consequent = [];
      this.next();
      if (isCase) {
        cur.test = this.parseExpression();
      } else {
        if (sawDefault) {
          this.raiseRecoverable(this.lastTokStart, "Multiple default clauses");
        }
        sawDefault = true;
        cur.test = null;
      }
      this.expect(types$1.colon);
    } else {
      if (!cur) {
        this.unexpected();
      }
      cur.consequent.push(this.parseStatement(null));
    }
  }
  this.exitScope();
  if (cur) {
    this.finishNode(cur, "SwitchCase");
  }
  this.next();
  this.labels.pop();
  return this.finishNode(node, "SwitchStatement");
};
pp$8.parseThrowStatement = function(node) {
  this.next();
  if (lineBreak.test(this.input.slice(this.lastTokEnd, this.start))) {
    this.raise(this.lastTokEnd, "Illegal newline after throw");
  }
  node.argument = this.parseExpression();
  this.semicolon();
  return this.finishNode(node, "ThrowStatement");
};
var empty$1 = [];
pp$8.parseCatchClauseParam = function() {
  var param = this.parseBindingAtom();
  var simple = param.type === "Identifier";
  this.enterScope(simple ? SCOPE_SIMPLE_CATCH : 0);
  this.checkLValPattern(param, simple ? BIND_SIMPLE_CATCH : BIND_LEXICAL);
  this.expect(types$1.parenR);
  return param;
};
pp$8.parseTryStatement = function(node) {
  this.next();
  node.block = this.parseBlock();
  node.handler = null;
  if (this.type === types$1._catch) {
    var clause = this.startNode();
    this.next();
    if (this.eat(types$1.parenL)) {
      clause.param = this.parseCatchClauseParam();
    } else {
      if (this.options.ecmaVersion < 10) {
        this.unexpected();
      }
      clause.param = null;
      this.enterScope(0);
    }
    clause.body = this.parseBlock(false);
    this.exitScope();
    node.handler = this.finishNode(clause, "CatchClause");
  }
  node.finalizer = this.eat(types$1._finally) ? this.parseBlock() : null;
  if (!node.handler && !node.finalizer) {
    this.raise(node.start, "Missing catch or finally clause");
  }
  return this.finishNode(node, "TryStatement");
};
pp$8.parseVarStatement = function(node, kind, allowMissingInitializer) {
  this.next();
  this.parseVar(node, false, kind, allowMissingInitializer);
  this.semicolon();
  return this.finishNode(node, "VariableDeclaration");
};
pp$8.parseWhileStatement = function(node) {
  this.next();
  node.test = this.parseParenExpression();
  this.labels.push(loopLabel);
  node.body = this.parseStatement("while");
  this.labels.pop();
  return this.finishNode(node, "WhileStatement");
};
pp$8.parseWithStatement = function(node) {
  if (this.strict) {
    this.raise(this.start, "'with' in strict mode");
  }
  this.next();
  node.object = this.parseParenExpression();
  node.body = this.parseStatement("with");
  return this.finishNode(node, "WithStatement");
};
pp$8.parseEmptyStatement = function(node) {
  this.next();
  return this.finishNode(node, "EmptyStatement");
};
pp$8.parseLabeledStatement = function(node, maybeName, expr, context) {
  for (var i$1 = 0, list3 = this.labels; i$1 < list3.length; i$1 += 1) {
    var label = list3[i$1];
    if (label.name === maybeName) {
      this.raise(expr.start, "Label '" + maybeName + "' is already declared");
    }
  }
  var kind = this.type.isLoop ? "loop" : this.type === types$1._switch ? "switch" : null;
  for (var i2 = this.labels.length - 1; i2 >= 0; i2--) {
    var label$1 = this.labels[i2];
    if (label$1.statementStart === node.start) {
      label$1.statementStart = this.start;
      label$1.kind = kind;
    } else {
      break;
    }
  }
  this.labels.push({ name: maybeName, kind, statementStart: this.start });
  node.body = this.parseStatement(context ? context.indexOf("label") === -1 ? context + "label" : context : "label");
  this.labels.pop();
  node.label = expr;
  return this.finishNode(node, "LabeledStatement");
};
pp$8.parseExpressionStatement = function(node, expr) {
  node.expression = expr;
  this.semicolon();
  return this.finishNode(node, "ExpressionStatement");
};
pp$8.parseBlock = function(createNewLexicalScope, node, exitStrict) {
  if (createNewLexicalScope === void 0) createNewLexicalScope = true;
  if (node === void 0) node = this.startNode();
  node.body = [];
  this.expect(types$1.braceL);
  if (createNewLexicalScope) {
    this.enterScope(0);
  }
  while (this.type !== types$1.braceR) {
    var stmt = this.parseStatement(null);
    node.body.push(stmt);
  }
  if (exitStrict) {
    this.strict = false;
  }
  this.next();
  if (createNewLexicalScope) {
    this.exitScope();
  }
  return this.finishNode(node, "BlockStatement");
};
pp$8.parseFor = function(node, init) {
  node.init = init;
  this.expect(types$1.semi);
  node.test = this.type === types$1.semi ? null : this.parseExpression();
  this.expect(types$1.semi);
  node.update = this.type === types$1.parenR ? null : this.parseExpression();
  this.expect(types$1.parenR);
  node.body = this.parseStatement("for");
  this.exitScope();
  this.labels.pop();
  return this.finishNode(node, "ForStatement");
};
pp$8.parseForIn = function(node, init) {
  var isForIn = this.type === types$1._in;
  this.next();
  if (init.type === "VariableDeclaration" && init.declarations[0].init != null && (!isForIn || this.options.ecmaVersion < 8 || this.strict || init.kind !== "var" || init.declarations[0].id.type !== "Identifier")) {
    this.raise(
      init.start,
      (isForIn ? "for-in" : "for-of") + " loop variable declaration may not have an initializer"
    );
  }
  node.left = init;
  node.right = isForIn ? this.parseExpression() : this.parseMaybeAssign();
  this.expect(types$1.parenR);
  node.body = this.parseStatement("for");
  this.exitScope();
  this.labels.pop();
  return this.finishNode(node, isForIn ? "ForInStatement" : "ForOfStatement");
};
pp$8.parseVar = function(node, isFor, kind, allowMissingInitializer) {
  node.declarations = [];
  node.kind = kind;
  for (; ; ) {
    var decl = this.startNode();
    this.parseVarId(decl, kind);
    if (this.eat(types$1.eq)) {
      decl.init = this.parseMaybeAssign(isFor);
    } else if (!allowMissingInitializer && kind === "const" && !(this.type === types$1._in || this.options.ecmaVersion >= 6 && this.isContextual("of"))) {
      this.unexpected();
    } else if (!allowMissingInitializer && (kind === "using" || kind === "await using") && this.options.ecmaVersion >= 17 && this.type !== types$1._in && !this.isContextual("of")) {
      this.raise(this.lastTokEnd, "Missing initializer in " + kind + " declaration");
    } else if (!allowMissingInitializer && decl.id.type !== "Identifier" && !(isFor && (this.type === types$1._in || this.isContextual("of")))) {
      this.raise(this.lastTokEnd, "Complex binding patterns require an initialization value");
    } else {
      decl.init = null;
    }
    node.declarations.push(this.finishNode(decl, "VariableDeclarator"));
    if (!this.eat(types$1.comma)) {
      break;
    }
  }
  return node;
};
pp$8.parseVarId = function(decl, kind) {
  decl.id = kind === "using" || kind === "await using" ? this.parseIdent() : this.parseBindingAtom();
  this.checkLValPattern(decl.id, kind === "var" ? BIND_VAR : BIND_LEXICAL, false);
};
var FUNC_STATEMENT = 1;
var FUNC_HANGING_STATEMENT = 2;
var FUNC_NULLABLE_ID = 4;
pp$8.parseFunction = function(node, statement, allowExpressionBody, isAsync, forInit) {
  this.initFunction(node);
  if (this.options.ecmaVersion >= 9 || this.options.ecmaVersion >= 6 && !isAsync) {
    if (this.type === types$1.star && statement & FUNC_HANGING_STATEMENT) {
      this.unexpected();
    }
    node.generator = this.eat(types$1.star);
  }
  if (this.options.ecmaVersion >= 8) {
    node.async = !!isAsync;
  }
  if (statement & FUNC_STATEMENT) {
    node.id = statement & FUNC_NULLABLE_ID && this.type !== types$1.name ? null : this.parseIdent();
    if (node.id && !(statement & FUNC_HANGING_STATEMENT)) {
      this.checkLValSimple(node.id, this.strict || node.generator || node.async ? this.treatFunctionsAsVar ? BIND_VAR : BIND_LEXICAL : BIND_FUNCTION);
    }
  }
  var oldYieldPos = this.yieldPos, oldAwaitPos = this.awaitPos, oldAwaitIdentPos = this.awaitIdentPos;
  this.yieldPos = 0;
  this.awaitPos = 0;
  this.awaitIdentPos = 0;
  this.enterScope(functionFlags(node.async, node.generator));
  if (!(statement & FUNC_STATEMENT)) {
    node.id = this.type === types$1.name ? this.parseIdent() : null;
  }
  this.parseFunctionParams(node);
  this.parseFunctionBody(node, allowExpressionBody, false, forInit);
  this.yieldPos = oldYieldPos;
  this.awaitPos = oldAwaitPos;
  this.awaitIdentPos = oldAwaitIdentPos;
  return this.finishNode(node, statement & FUNC_STATEMENT ? "FunctionDeclaration" : "FunctionExpression");
};
pp$8.parseFunctionParams = function(node) {
  this.expect(types$1.parenL);
  node.params = this.parseBindingList(types$1.parenR, false, this.options.ecmaVersion >= 8);
  this.checkYieldAwaitInDefaultParams();
};
pp$8.parseClass = function(node, isStatement) {
  this.next();
  var oldStrict = this.strict;
  this.strict = true;
  this.parseClassId(node, isStatement);
  this.parseClassSuper(node);
  var privateNameMap = this.enterClassBody();
  var classBody = this.startNode();
  var hadConstructor = false;
  classBody.body = [];
  this.expect(types$1.braceL);
  while (this.type !== types$1.braceR) {
    var element = this.parseClassElement(node.superClass !== null);
    if (element) {
      classBody.body.push(element);
      if (element.type === "MethodDefinition" && element.kind === "constructor") {
        if (hadConstructor) {
          this.raiseRecoverable(element.start, "Duplicate constructor in the same class");
        }
        hadConstructor = true;
      } else if (element.key && element.key.type === "PrivateIdentifier" && isPrivateNameConflicted(privateNameMap, element)) {
        this.raiseRecoverable(element.key.start, "Identifier '#" + element.key.name + "' has already been declared");
      }
    }
  }
  this.strict = oldStrict;
  this.next();
  node.body = this.finishNode(classBody, "ClassBody");
  this.exitClassBody();
  return this.finishNode(node, isStatement ? "ClassDeclaration" : "ClassExpression");
};
pp$8.parseClassElement = function(constructorAllowsSuper) {
  if (this.eat(types$1.semi)) {
    return null;
  }
  var ecmaVersion2 = this.options.ecmaVersion;
  var node = this.startNode();
  var keyName = "";
  var isGenerator = false;
  var isAsync = false;
  var kind = "method";
  var isStatic = false;
  if (this.eatContextual("static")) {
    if (ecmaVersion2 >= 13 && this.eat(types$1.braceL)) {
      this.parseClassStaticBlock(node);
      return node;
    }
    if (this.isClassElementNameStart() || this.type === types$1.star) {
      isStatic = true;
    } else {
      keyName = "static";
    }
  }
  node.static = isStatic;
  if (!keyName && ecmaVersion2 >= 8 && this.eatContextual("async")) {
    if ((this.isClassElementNameStart() || this.type === types$1.star) && !this.canInsertSemicolon()) {
      isAsync = true;
    } else {
      keyName = "async";
    }
  }
  if (!keyName && (ecmaVersion2 >= 9 || !isAsync) && this.eat(types$1.star)) {
    isGenerator = true;
  }
  if (!keyName && !isAsync && !isGenerator) {
    var lastValue = this.value;
    if (this.eatContextual("get") || this.eatContextual("set")) {
      if (this.isClassElementNameStart()) {
        kind = lastValue;
      } else {
        keyName = lastValue;
      }
    }
  }
  if (keyName) {
    node.computed = false;
    node.key = this.startNodeAt(this.lastTokStart, this.lastTokStartLoc);
    node.key.name = keyName;
    this.finishNode(node.key, "Identifier");
  } else {
    this.parseClassElementName(node);
  }
  if (ecmaVersion2 < 13 || this.type === types$1.parenL || kind !== "method" || isGenerator || isAsync) {
    var isConstructor = !node.static && checkKeyName(node, "constructor");
    var allowsDirectSuper = isConstructor && constructorAllowsSuper;
    if (isConstructor && kind !== "method") {
      this.raise(node.key.start, "Constructor can't have get/set modifier");
    }
    node.kind = isConstructor ? "constructor" : kind;
    this.parseClassMethod(node, isGenerator, isAsync, allowsDirectSuper);
  } else {
    this.parseClassField(node);
  }
  return node;
};
pp$8.isClassElementNameStart = function() {
  return this.type === types$1.name || this.type === types$1.privateId || this.type === types$1.num || this.type === types$1.string || this.type === types$1.bracketL || this.type.keyword;
};
pp$8.parseClassElementName = function(element) {
  if (this.type === types$1.privateId) {
    if (this.value === "constructor") {
      this.raise(this.start, "Classes can't have an element named '#constructor'");
    }
    element.computed = false;
    element.key = this.parsePrivateIdent();
  } else {
    this.parsePropertyName(element);
  }
};
pp$8.parseClassMethod = function(method, isGenerator, isAsync, allowsDirectSuper) {
  var key = method.key;
  if (method.kind === "constructor") {
    if (isGenerator) {
      this.raise(key.start, "Constructor can't be a generator");
    }
    if (isAsync) {
      this.raise(key.start, "Constructor can't be an async method");
    }
  } else if (method.static && checkKeyName(method, "prototype")) {
    this.raise(key.start, "Classes may not have a static property named prototype");
  }
  var value = method.value = this.parseMethod(isGenerator, isAsync, allowsDirectSuper);
  if (method.kind === "get" && value.params.length !== 0) {
    this.raiseRecoverable(value.start, "getter should have no params");
  }
  if (method.kind === "set" && value.params.length !== 1) {
    this.raiseRecoverable(value.start, "setter should have exactly one param");
  }
  if (method.kind === "set" && value.params[0].type === "RestElement") {
    this.raiseRecoverable(value.params[0].start, "Setter cannot use rest params");
  }
  return this.finishNode(method, "MethodDefinition");
};
pp$8.parseClassField = function(field) {
  if (checkKeyName(field, "constructor")) {
    this.raise(field.key.start, "Classes can't have a field named 'constructor'");
  } else if (field.static && checkKeyName(field, "prototype")) {
    this.raise(field.key.start, "Classes can't have a static field named 'prototype'");
  }
  if (this.eat(types$1.eq)) {
    this.enterScope(SCOPE_CLASS_FIELD_INIT | SCOPE_SUPER);
    field.value = this.parseMaybeAssign();
    this.exitScope();
  } else {
    field.value = null;
  }
  this.semicolon();
  return this.finishNode(field, "PropertyDefinition");
};
pp$8.parseClassStaticBlock = function(node) {
  node.body = [];
  var oldLabels = this.labels;
  this.labels = [];
  this.enterScope(SCOPE_CLASS_STATIC_BLOCK | SCOPE_SUPER);
  while (this.type !== types$1.braceR) {
    var stmt = this.parseStatement(null);
    node.body.push(stmt);
  }
  this.next();
  this.exitScope();
  this.labels = oldLabels;
  return this.finishNode(node, "StaticBlock");
};
pp$8.parseClassId = function(node, isStatement) {
  if (this.type === types$1.name) {
    node.id = this.parseIdent();
    if (isStatement) {
      this.checkLValSimple(node.id, BIND_LEXICAL, false);
    }
  } else {
    if (isStatement === true) {
      this.unexpected();
    }
    node.id = null;
  }
};
pp$8.parseClassSuper = function(node) {
  node.superClass = this.eat(types$1._extends) ? this.parseExprSubscripts(null, false) : null;
};
pp$8.enterClassBody = function() {
  var element = { declared: /* @__PURE__ */ Object.create(null), used: [] };
  this.privateNameStack.push(element);
  return element.declared;
};
pp$8.exitClassBody = function() {
  var ref2 = this.privateNameStack.pop();
  var declared = ref2.declared;
  var used = ref2.used;
  if (!this.options.checkPrivateFields) {
    return;
  }
  var len = this.privateNameStack.length;
  var parent = len === 0 ? null : this.privateNameStack[len - 1];
  for (var i2 = 0; i2 < used.length; ++i2) {
    var id = used[i2];
    if (!hasOwn(declared, id.name)) {
      if (parent) {
        parent.used.push(id);
      } else {
        this.raiseRecoverable(id.start, "Private field '#" + id.name + "' must be declared in an enclosing class");
      }
    }
  }
};
function isPrivateNameConflicted(privateNameMap, element) {
  var name = element.key.name;
  var curr = privateNameMap[name];
  var next = "true";
  if (element.type === "MethodDefinition" && (element.kind === "get" || element.kind === "set")) {
    next = (element.static ? "s" : "i") + element.kind;
  }
  if (curr === "iget" && next === "iset" || curr === "iset" && next === "iget" || curr === "sget" && next === "sset" || curr === "sset" && next === "sget") {
    privateNameMap[name] = "true";
    return false;
  } else if (!curr) {
    privateNameMap[name] = next;
    return false;
  } else {
    return true;
  }
}
function checkKeyName(node, name) {
  var computed = node.computed;
  var key = node.key;
  return !computed && (key.type === "Identifier" && key.name === name || key.type === "Literal" && key.value === name);
}
pp$8.parseExportAllDeclaration = function(node, exports) {
  if (this.options.ecmaVersion >= 11) {
    if (this.eatContextual("as")) {
      node.exported = this.parseModuleExportName();
      this.checkExport(exports, node.exported, this.lastTokStart);
    } else {
      node.exported = null;
    }
  }
  this.expectContextual("from");
  if (this.type !== types$1.string) {
    this.unexpected();
  }
  node.source = this.parseExprAtom();
  if (this.options.ecmaVersion >= 16) {
    node.attributes = this.parseWithClause();
  }
  this.semicolon();
  return this.finishNode(node, "ExportAllDeclaration");
};
pp$8.parseExport = function(node, exports) {
  this.next();
  if (this.eat(types$1.star)) {
    return this.parseExportAllDeclaration(node, exports);
  }
  if (this.eat(types$1._default)) {
    this.checkExport(exports, "default", this.lastTokStart);
    node.declaration = this.parseExportDefaultDeclaration();
    return this.finishNode(node, "ExportDefaultDeclaration");
  }
  if (this.shouldParseExportStatement()) {
    node.declaration = this.parseExportDeclaration(node);
    if (node.declaration.type === "VariableDeclaration") {
      this.checkVariableExport(exports, node.declaration.declarations);
    } else {
      this.checkExport(exports, node.declaration.id, node.declaration.id.start);
    }
    node.specifiers = [];
    node.source = null;
    if (this.options.ecmaVersion >= 16) {
      node.attributes = [];
    }
  } else {
    node.declaration = null;
    node.specifiers = this.parseExportSpecifiers(exports);
    if (this.eatContextual("from")) {
      if (this.type !== types$1.string) {
        this.unexpected();
      }
      node.source = this.parseExprAtom();
      if (this.options.ecmaVersion >= 16) {
        node.attributes = this.parseWithClause();
      }
    } else {
      for (var i2 = 0, list3 = node.specifiers; i2 < list3.length; i2 += 1) {
        var spec = list3[i2];
        this.checkUnreserved(spec.local);
        this.checkLocalExport(spec.local);
        if (spec.local.type === "Literal") {
          this.raise(spec.local.start, "A string literal cannot be used as an exported binding without `from`.");
        }
      }
      node.source = null;
      if (this.options.ecmaVersion >= 16) {
        node.attributes = [];
      }
    }
    this.semicolon();
  }
  return this.finishNode(node, "ExportNamedDeclaration");
};
pp$8.parseExportDeclaration = function(node) {
  return this.parseStatement(null);
};
pp$8.parseExportDefaultDeclaration = function() {
  var isAsync;
  if (this.type === types$1._function || (isAsync = this.isAsyncFunction())) {
    var fNode = this.startNode();
    this.next();
    if (isAsync) {
      this.next();
    }
    return this.parseFunction(fNode, FUNC_STATEMENT | FUNC_NULLABLE_ID, false, isAsync);
  } else if (this.type === types$1._class) {
    var cNode = this.startNode();
    return this.parseClass(cNode, "nullableID");
  } else {
    var declaration = this.parseMaybeAssign();
    this.semicolon();
    return declaration;
  }
};
pp$8.checkExport = function(exports, name, pos) {
  if (!exports) {
    return;
  }
  if (typeof name !== "string") {
    name = name.type === "Identifier" ? name.name : name.value;
  }
  if (hasOwn(exports, name)) {
    this.raiseRecoverable(pos, "Duplicate export '" + name + "'");
  }
  exports[name] = true;
};
pp$8.checkPatternExport = function(exports, pat) {
  var type = pat.type;
  if (type === "Identifier") {
    this.checkExport(exports, pat, pat.start);
  } else if (type === "ObjectPattern") {
    for (var i2 = 0, list3 = pat.properties; i2 < list3.length; i2 += 1) {
      var prop = list3[i2];
      this.checkPatternExport(exports, prop);
    }
  } else if (type === "ArrayPattern") {
    for (var i$1 = 0, list$1 = pat.elements; i$1 < list$1.length; i$1 += 1) {
      var elt = list$1[i$1];
      if (elt) {
        this.checkPatternExport(exports, elt);
      }
    }
  } else if (type === "Property") {
    this.checkPatternExport(exports, pat.value);
  } else if (type === "AssignmentPattern") {
    this.checkPatternExport(exports, pat.left);
  } else if (type === "RestElement") {
    this.checkPatternExport(exports, pat.argument);
  }
};
pp$8.checkVariableExport = function(exports, decls) {
  if (!exports) {
    return;
  }
  for (var i2 = 0, list3 = decls; i2 < list3.length; i2 += 1) {
    var decl = list3[i2];
    this.checkPatternExport(exports, decl.id);
  }
};
pp$8.shouldParseExportStatement = function() {
  return this.type.keyword === "var" || this.type.keyword === "const" || this.type.keyword === "class" || this.type.keyword === "function" || this.isLet() || this.isAsyncFunction();
};
pp$8.parseExportSpecifier = function(exports) {
  var node = this.startNode();
  node.local = this.parseModuleExportName();
  node.exported = this.eatContextual("as") ? this.parseModuleExportName() : node.local;
  this.checkExport(
    exports,
    node.exported,
    node.exported.start
  );
  return this.finishNode(node, "ExportSpecifier");
};
pp$8.parseExportSpecifiers = function(exports) {
  var nodes = [], first = true;
  this.expect(types$1.braceL);
  while (!this.eat(types$1.braceR)) {
    if (!first) {
      this.expect(types$1.comma);
      if (this.afterTrailingComma(types$1.braceR)) {
        break;
      }
    } else {
      first = false;
    }
    nodes.push(this.parseExportSpecifier(exports));
  }
  return nodes;
};
pp$8.parseImport = function(node) {
  this.next();
  if (this.type === types$1.string) {
    node.specifiers = empty$1;
    node.source = this.parseExprAtom();
  } else {
    node.specifiers = this.parseImportSpecifiers();
    this.expectContextual("from");
    node.source = this.type === types$1.string ? this.parseExprAtom() : this.unexpected();
  }
  if (this.options.ecmaVersion >= 16) {
    node.attributes = this.parseWithClause();
  }
  this.semicolon();
  return this.finishNode(node, "ImportDeclaration");
};
pp$8.parseImportSpecifier = function() {
  var node = this.startNode();
  node.imported = this.parseModuleExportName();
  if (this.eatContextual("as")) {
    node.local = this.parseIdent();
  } else {
    this.checkUnreserved(node.imported);
    node.local = node.imported;
  }
  this.checkLValSimple(node.local, BIND_LEXICAL);
  return this.finishNode(node, "ImportSpecifier");
};
pp$8.parseImportDefaultSpecifier = function() {
  var node = this.startNode();
  node.local = this.parseIdent();
  this.checkLValSimple(node.local, BIND_LEXICAL);
  return this.finishNode(node, "ImportDefaultSpecifier");
};
pp$8.parseImportNamespaceSpecifier = function() {
  var node = this.startNode();
  this.next();
  this.expectContextual("as");
  node.local = this.parseIdent();
  this.checkLValSimple(node.local, BIND_LEXICAL);
  return this.finishNode(node, "ImportNamespaceSpecifier");
};
pp$8.parseImportSpecifiers = function() {
  var nodes = [], first = true;
  if (this.type === types$1.name) {
    nodes.push(this.parseImportDefaultSpecifier());
    if (!this.eat(types$1.comma)) {
      return nodes;
    }
  }
  if (this.type === types$1.star) {
    nodes.push(this.parseImportNamespaceSpecifier());
    return nodes;
  }
  this.expect(types$1.braceL);
  while (!this.eat(types$1.braceR)) {
    if (!first) {
      this.expect(types$1.comma);
      if (this.afterTrailingComma(types$1.braceR)) {
        break;
      }
    } else {
      first = false;
    }
    nodes.push(this.parseImportSpecifier());
  }
  return nodes;
};
pp$8.parseWithClause = function() {
  var nodes = [];
  if (!this.eat(types$1._with)) {
    return nodes;
  }
  this.expect(types$1.braceL);
  var attributeKeys = {};
  var first = true;
  while (!this.eat(types$1.braceR)) {
    if (!first) {
      this.expect(types$1.comma);
      if (this.afterTrailingComma(types$1.braceR)) {
        break;
      }
    } else {
      first = false;
    }
    var attr = this.parseImportAttribute();
    var keyName = attr.key.type === "Identifier" ? attr.key.name : attr.key.value;
    if (hasOwn(attributeKeys, keyName)) {
      this.raiseRecoverable(attr.key.start, "Duplicate attribute key '" + keyName + "'");
    }
    attributeKeys[keyName] = true;
    nodes.push(attr);
  }
  return nodes;
};
pp$8.parseImportAttribute = function() {
  var node = this.startNode();
  node.key = this.type === types$1.string ? this.parseExprAtom() : this.parseIdent(this.options.allowReserved !== "never");
  this.expect(types$1.colon);
  if (this.type !== types$1.string) {
    this.unexpected();
  }
  node.value = this.parseExprAtom();
  return this.finishNode(node, "ImportAttribute");
};
pp$8.parseModuleExportName = function() {
  if (this.options.ecmaVersion >= 13 && this.type === types$1.string) {
    var stringLiteral = this.parseLiteral(this.value);
    if (loneSurrogate.test(stringLiteral.value)) {
      this.raise(stringLiteral.start, "An export name cannot include a lone surrogate.");
    }
    return stringLiteral;
  }
  return this.parseIdent(true);
};
pp$8.adaptDirectivePrologue = function(statements) {
  for (var i2 = 0; i2 < statements.length && this.isDirectiveCandidate(statements[i2]); ++i2) {
    statements[i2].directive = statements[i2].expression.raw.slice(1, -1);
  }
};
pp$8.isDirectiveCandidate = function(statement) {
  return this.options.ecmaVersion >= 5 && statement.type === "ExpressionStatement" && statement.expression.type === "Literal" && typeof statement.expression.value === "string" && // Reject parenthesized strings.
  (this.input[statement.start] === '"' || this.input[statement.start] === "'");
};
var pp$7 = Parser.prototype;
pp$7.toAssignable = function(node, isBinding, refDestructuringErrors) {
  if (this.options.ecmaVersion >= 6 && node) {
    switch (node.type) {
      case "Identifier":
        if (this.inAsync && node.name === "await") {
          this.raise(node.start, "Cannot use 'await' as identifier inside an async function");
        }
        break;
      case "ObjectPattern":
      case "ArrayPattern":
      case "AssignmentPattern":
      case "RestElement":
        break;
      case "ObjectExpression":
        node.type = "ObjectPattern";
        if (refDestructuringErrors) {
          this.checkPatternErrors(refDestructuringErrors, true);
        }
        for (var i2 = 0, list3 = node.properties; i2 < list3.length; i2 += 1) {
          var prop = list3[i2];
          this.toAssignable(prop, isBinding);
          if (prop.type === "RestElement" && (prop.argument.type === "ArrayPattern" || prop.argument.type === "ObjectPattern")) {
            this.raise(prop.argument.start, "Unexpected token");
          }
        }
        break;
      case "Property":
        if (node.kind !== "init") {
          this.raise(node.key.start, "Object pattern can't contain getter or setter");
        }
        this.toAssignable(node.value, isBinding);
        break;
      case "ArrayExpression":
        node.type = "ArrayPattern";
        if (refDestructuringErrors) {
          this.checkPatternErrors(refDestructuringErrors, true);
        }
        this.toAssignableList(node.elements, isBinding);
        break;
      case "SpreadElement":
        node.type = "RestElement";
        this.toAssignable(node.argument, isBinding);
        if (node.argument.type === "AssignmentPattern") {
          this.raise(node.argument.start, "Rest elements cannot have a default value");
        }
        break;
      case "AssignmentExpression":
        if (node.operator !== "=") {
          this.raise(node.left.end, "Only '=' operator can be used for specifying default value.");
        }
        node.type = "AssignmentPattern";
        delete node.operator;
        this.toAssignable(node.left, isBinding);
        break;
      case "ParenthesizedExpression":
        this.toAssignable(node.expression, isBinding, refDestructuringErrors);
        break;
      case "ChainExpression":
        this.raiseRecoverable(node.start, "Optional chaining cannot appear in left-hand side");
        break;
      case "MemberExpression":
        if (!isBinding) {
          break;
        }
      default:
        this.raise(node.start, "Assigning to rvalue");
    }
  } else if (refDestructuringErrors) {
    this.checkPatternErrors(refDestructuringErrors, true);
  }
  return node;
};
pp$7.toAssignableList = function(exprList, isBinding) {
  var end = exprList.length;
  for (var i2 = 0; i2 < end; i2++) {
    var elt = exprList[i2];
    if (elt) {
      this.toAssignable(elt, isBinding);
    }
  }
  if (end) {
    var last = exprList[end - 1];
    if (this.options.ecmaVersion === 6 && isBinding && last && last.type === "RestElement" && last.argument.type !== "Identifier") {
      this.unexpected(last.argument.start);
    }
  }
  return exprList;
};
pp$7.parseSpread = function(refDestructuringErrors) {
  var node = this.startNode();
  this.next();
  node.argument = this.parseMaybeAssign(false, refDestructuringErrors);
  return this.finishNode(node, "SpreadElement");
};
pp$7.parseRestBinding = function() {
  var node = this.startNode();
  this.next();
  if (this.options.ecmaVersion === 6 && this.type !== types$1.name) {
    this.unexpected();
  }
  node.argument = this.parseBindingAtom();
  return this.finishNode(node, "RestElement");
};
pp$7.parseBindingAtom = function() {
  if (this.options.ecmaVersion >= 6) {
    switch (this.type) {
      case types$1.bracketL:
        var node = this.startNode();
        this.next();
        node.elements = this.parseBindingList(types$1.bracketR, true, true);
        return this.finishNode(node, "ArrayPattern");
      case types$1.braceL:
        return this.parseObj(true);
    }
  }
  return this.parseIdent();
};
pp$7.parseBindingList = function(close, allowEmpty, allowTrailingComma, allowModifiers) {
  var elts = [], first = true;
  while (!this.eat(close)) {
    if (first) {
      first = false;
    } else {
      this.expect(types$1.comma);
    }
    if (allowEmpty && this.type === types$1.comma) {
      elts.push(null);
    } else if (allowTrailingComma && this.afterTrailingComma(close)) {
      break;
    } else if (this.type === types$1.ellipsis) {
      var rest = this.parseRestBinding();
      this.parseBindingListItem(rest);
      elts.push(rest);
      if (this.type === types$1.comma) {
        this.raiseRecoverable(this.start, "Comma is not permitted after the rest element");
      }
      this.expect(close);
      break;
    } else {
      elts.push(this.parseAssignableListItem(allowModifiers));
    }
  }
  return elts;
};
pp$7.parseAssignableListItem = function(allowModifiers) {
  var elem = this.parseMaybeDefault(this.start, this.startLoc);
  this.parseBindingListItem(elem);
  return elem;
};
pp$7.parseBindingListItem = function(param) {
  return param;
};
pp$7.parseMaybeDefault = function(startPos, startLoc, left) {
  left = left || this.parseBindingAtom();
  if (this.options.ecmaVersion < 6 || !this.eat(types$1.eq)) {
    return left;
  }
  var node = this.startNodeAt(startPos, startLoc);
  node.left = left;
  node.right = this.parseMaybeAssign();
  return this.finishNode(node, "AssignmentPattern");
};
pp$7.checkLValSimple = function(expr, bindingType, checkClashes) {
  if (bindingType === void 0) bindingType = BIND_NONE;
  var isBind = bindingType !== BIND_NONE;
  switch (expr.type) {
    case "Identifier":
      if (this.strict && this.reservedWordsStrictBind.test(expr.name)) {
        this.raiseRecoverable(expr.start, (isBind ? "Binding " : "Assigning to ") + expr.name + " in strict mode");
      }
      if (isBind) {
        if (bindingType === BIND_LEXICAL && expr.name === "let") {
          this.raiseRecoverable(expr.start, "let is disallowed as a lexically bound name");
        }
        if (checkClashes) {
          if (hasOwn(checkClashes, expr.name)) {
            this.raiseRecoverable(expr.start, "Argument name clash");
          }
          checkClashes[expr.name] = true;
        }
        if (bindingType !== BIND_OUTSIDE) {
          this.declareName(expr.name, bindingType, expr.start);
        }
      }
      break;
    case "ChainExpression":
      this.raiseRecoverable(expr.start, "Optional chaining cannot appear in left-hand side");
      break;
    case "MemberExpression":
      if (isBind) {
        this.raiseRecoverable(expr.start, "Binding member expression");
      }
      break;
    case "ParenthesizedExpression":
      if (isBind) {
        this.raiseRecoverable(expr.start, "Binding parenthesized expression");
      }
      return this.checkLValSimple(expr.expression, bindingType, checkClashes);
    default:
      this.raise(expr.start, (isBind ? "Binding" : "Assigning to") + " rvalue");
  }
};
pp$7.checkLValPattern = function(expr, bindingType, checkClashes) {
  if (bindingType === void 0) bindingType = BIND_NONE;
  switch (expr.type) {
    case "ObjectPattern":
      for (var i2 = 0, list3 = expr.properties; i2 < list3.length; i2 += 1) {
        var prop = list3[i2];
        this.checkLValInnerPattern(prop, bindingType, checkClashes);
      }
      break;
    case "ArrayPattern":
      for (var i$1 = 0, list$1 = expr.elements; i$1 < list$1.length; i$1 += 1) {
        var elem = list$1[i$1];
        if (elem) {
          this.checkLValInnerPattern(elem, bindingType, checkClashes);
        }
      }
      break;
    default:
      this.checkLValSimple(expr, bindingType, checkClashes);
  }
};
pp$7.checkLValInnerPattern = function(expr, bindingType, checkClashes) {
  if (bindingType === void 0) bindingType = BIND_NONE;
  switch (expr.type) {
    case "Property":
      this.checkLValInnerPattern(expr.value, bindingType, checkClashes);
      break;
    case "AssignmentPattern":
      this.checkLValPattern(expr.left, bindingType, checkClashes);
      break;
    case "RestElement":
      this.checkLValPattern(expr.argument, bindingType, checkClashes);
      break;
    default:
      this.checkLValPattern(expr, bindingType, checkClashes);
  }
};
var TokContext = function TokContext2(token, isExpr, preserveSpace, override, generator) {
  this.token = token;
  this.isExpr = !!isExpr;
  this.preserveSpace = !!preserveSpace;
  this.override = override;
  this.generator = !!generator;
};
var types = {
  b_stat: new TokContext("{", false),
  b_expr: new TokContext("{", true),
  b_tmpl: new TokContext("${", false),
  p_stat: new TokContext("(", false),
  p_expr: new TokContext("(", true),
  q_tmpl: new TokContext("`", true, true, function(p) {
    return p.tryReadTemplateToken();
  }),
  f_stat: new TokContext("function", false),
  f_expr: new TokContext("function", true),
  f_expr_gen: new TokContext("function", true, false, null, true),
  f_gen: new TokContext("function", false, false, null, true)
};
var pp$6 = Parser.prototype;
pp$6.initialContext = function() {
  return [types.b_stat];
};
pp$6.curContext = function() {
  return this.context[this.context.length - 1];
};
pp$6.braceIsBlock = function(prevType) {
  var parent = this.curContext();
  if (parent === types.f_expr || parent === types.f_stat) {
    return true;
  }
  if (prevType === types$1.colon && (parent === types.b_stat || parent === types.b_expr)) {
    return !parent.isExpr;
  }
  if (prevType === types$1._return || prevType === types$1.name && this.exprAllowed) {
    return lineBreak.test(this.input.slice(this.lastTokEnd, this.start));
  }
  if (prevType === types$1._else || prevType === types$1.semi || prevType === types$1.eof || prevType === types$1.parenR || prevType === types$1.arrow) {
    return true;
  }
  if (prevType === types$1.braceL) {
    return parent === types.b_stat;
  }
  if (prevType === types$1._var || prevType === types$1._const || prevType === types$1.name) {
    return false;
  }
  return !this.exprAllowed;
};
pp$6.inGeneratorContext = function() {
  for (var i2 = this.context.length - 1; i2 >= 1; i2--) {
    var context = this.context[i2];
    if (context.token === "function") {
      return context.generator;
    }
  }
  return false;
};
pp$6.updateContext = function(prevType) {
  var update, type = this.type;
  if (type.keyword && prevType === types$1.dot) {
    this.exprAllowed = false;
  } else if (update = type.updateContext) {
    update.call(this, prevType);
  } else {
    this.exprAllowed = type.beforeExpr;
  }
};
pp$6.overrideContext = function(tokenCtx) {
  if (this.curContext() !== tokenCtx) {
    this.context[this.context.length - 1] = tokenCtx;
  }
};
types$1.parenR.updateContext = types$1.braceR.updateContext = function() {
  if (this.context.length === 1) {
    this.exprAllowed = true;
    return;
  }
  var out = this.context.pop();
  if (out === types.b_stat && this.curContext().token === "function") {
    out = this.context.pop();
  }
  this.exprAllowed = !out.isExpr;
};
types$1.braceL.updateContext = function(prevType) {
  this.context.push(this.braceIsBlock(prevType) ? types.b_stat : types.b_expr);
  this.exprAllowed = true;
};
types$1.dollarBraceL.updateContext = function() {
  this.context.push(types.b_tmpl);
  this.exprAllowed = true;
};
types$1.parenL.updateContext = function(prevType) {
  var statementParens = prevType === types$1._if || prevType === types$1._for || prevType === types$1._with || prevType === types$1._while;
  this.context.push(statementParens ? types.p_stat : types.p_expr);
  this.exprAllowed = true;
};
types$1.incDec.updateContext = function() {
};
types$1._function.updateContext = types$1._class.updateContext = function(prevType) {
  if (prevType.beforeExpr && prevType !== types$1._else && !(prevType === types$1.semi && this.curContext() !== types.p_stat) && !(prevType === types$1._return && lineBreak.test(this.input.slice(this.lastTokEnd, this.start))) && !((prevType === types$1.colon || prevType === types$1.braceL) && this.curContext() === types.b_stat)) {
    this.context.push(types.f_expr);
  } else {
    this.context.push(types.f_stat);
  }
  this.exprAllowed = false;
};
types$1.colon.updateContext = function() {
  if (this.curContext().token === "function") {
    this.context.pop();
  }
  this.exprAllowed = true;
};
types$1.backQuote.updateContext = function() {
  if (this.curContext() === types.q_tmpl) {
    this.context.pop();
  } else {
    this.context.push(types.q_tmpl);
  }
  this.exprAllowed = false;
};
types$1.star.updateContext = function(prevType) {
  if (prevType === types$1._function) {
    var index = this.context.length - 1;
    if (this.context[index] === types.f_expr) {
      this.context[index] = types.f_expr_gen;
    } else {
      this.context[index] = types.f_gen;
    }
  }
  this.exprAllowed = true;
};
types$1.name.updateContext = function(prevType) {
  var allowed = false;
  if (this.options.ecmaVersion >= 6 && prevType !== types$1.dot) {
    if (this.value === "of" && !this.exprAllowed || this.value === "yield" && this.inGeneratorContext()) {
      allowed = true;
    }
  }
  this.exprAllowed = allowed;
};
var pp$5 = Parser.prototype;
pp$5.checkPropClash = function(prop, propHash, refDestructuringErrors) {
  if (this.options.ecmaVersion >= 9 && prop.type === "SpreadElement") {
    return;
  }
  if (this.options.ecmaVersion >= 6 && (prop.computed || prop.method || prop.shorthand)) {
    return;
  }
  var key = prop.key;
  var name;
  switch (key.type) {
    case "Identifier":
      name = key.name;
      break;
    case "Literal":
      name = String(key.value);
      break;
    default:
      return;
  }
  var kind = prop.kind;
  if (this.options.ecmaVersion >= 6) {
    if (name === "__proto__" && kind === "init") {
      if (propHash.proto) {
        if (refDestructuringErrors) {
          if (refDestructuringErrors.doubleProto < 0) {
            refDestructuringErrors.doubleProto = key.start;
          }
        } else {
          this.raiseRecoverable(key.start, "Redefinition of __proto__ property");
        }
      }
      propHash.proto = true;
    }
    return;
  }
  name = "$" + name;
  var other = propHash[name];
  if (other) {
    var redefinition;
    if (kind === "init") {
      redefinition = this.strict && other.init || other.get || other.set;
    } else {
      redefinition = other.init || other[kind];
    }
    if (redefinition) {
      this.raiseRecoverable(key.start, "Redefinition of property");
    }
  } else {
    other = propHash[name] = {
      init: false,
      get: false,
      set: false
    };
  }
  other[kind] = true;
};
pp$5.parseExpression = function(forInit, refDestructuringErrors) {
  var startPos = this.start, startLoc = this.startLoc;
  var expr = this.parseMaybeAssign(forInit, refDestructuringErrors);
  if (this.type === types$1.comma) {
    var node = this.startNodeAt(startPos, startLoc);
    node.expressions = [expr];
    while (this.eat(types$1.comma)) {
      node.expressions.push(this.parseMaybeAssign(forInit, refDestructuringErrors));
    }
    return this.finishNode(node, "SequenceExpression");
  }
  return expr;
};
pp$5.parseMaybeAssign = function(forInit, refDestructuringErrors, afterLeftParse) {
  if (this.isContextual("yield")) {
    if (this.inGenerator) {
      return this.parseYield(forInit);
    } else {
      this.exprAllowed = false;
    }
  }
  var ownDestructuringErrors = false, oldParenAssign = -1, oldTrailingComma = -1, oldDoubleProto = -1;
  if (refDestructuringErrors) {
    oldParenAssign = refDestructuringErrors.parenthesizedAssign;
    oldTrailingComma = refDestructuringErrors.trailingComma;
    oldDoubleProto = refDestructuringErrors.doubleProto;
    refDestructuringErrors.parenthesizedAssign = refDestructuringErrors.trailingComma = -1;
  } else {
    refDestructuringErrors = new DestructuringErrors();
    ownDestructuringErrors = true;
  }
  var startPos = this.start, startLoc = this.startLoc;
  if (this.type === types$1.parenL || this.type === types$1.name) {
    this.potentialArrowAt = this.start;
    this.potentialArrowInForAwait = forInit === "await";
  }
  var left = this.parseMaybeConditional(forInit, refDestructuringErrors);
  if (afterLeftParse) {
    left = afterLeftParse.call(this, left, startPos, startLoc);
  }
  if (this.type.isAssign) {
    var node = this.startNodeAt(startPos, startLoc);
    node.operator = this.value;
    if (this.type === types$1.eq) {
      left = this.toAssignable(left, false, refDestructuringErrors);
    }
    if (!ownDestructuringErrors) {
      refDestructuringErrors.parenthesizedAssign = refDestructuringErrors.trailingComma = refDestructuringErrors.doubleProto = -1;
    }
    if (refDestructuringErrors.shorthandAssign >= left.start) {
      refDestructuringErrors.shorthandAssign = -1;
    }
    if (this.type === types$1.eq) {
      this.checkLValPattern(left);
    } else {
      this.checkLValSimple(left);
    }
    node.left = left;
    this.next();
    node.right = this.parseMaybeAssign(forInit);
    if (oldDoubleProto > -1) {
      refDestructuringErrors.doubleProto = oldDoubleProto;
    }
    return this.finishNode(node, "AssignmentExpression");
  } else {
    if (ownDestructuringErrors) {
      this.checkExpressionErrors(refDestructuringErrors, true);
    }
  }
  if (oldParenAssign > -1) {
    refDestructuringErrors.parenthesizedAssign = oldParenAssign;
  }
  if (oldTrailingComma > -1) {
    refDestructuringErrors.trailingComma = oldTrailingComma;
  }
  return left;
};
pp$5.parseMaybeConditional = function(forInit, refDestructuringErrors) {
  var startPos = this.start, startLoc = this.startLoc;
  var expr = this.parseExprOps(forInit, refDestructuringErrors);
  if (this.checkExpressionErrors(refDestructuringErrors)) {
    return expr;
  }
  if (this.eat(types$1.question)) {
    var node = this.startNodeAt(startPos, startLoc);
    node.test = expr;
    node.consequent = this.parseMaybeAssign();
    this.expect(types$1.colon);
    node.alternate = this.parseMaybeAssign(forInit);
    return this.finishNode(node, "ConditionalExpression");
  }
  return expr;
};
pp$5.parseExprOps = function(forInit, refDestructuringErrors) {
  var startPos = this.start, startLoc = this.startLoc;
  var expr = this.parseMaybeUnary(refDestructuringErrors, false, false, forInit);
  if (this.checkExpressionErrors(refDestructuringErrors)) {
    return expr;
  }
  return expr.start === startPos && expr.type === "ArrowFunctionExpression" ? expr : this.parseExprOp(expr, startPos, startLoc, -1, forInit);
};
pp$5.parseExprOp = function(left, leftStartPos, leftStartLoc, minPrec, forInit) {
  var prec = this.type.binop;
  if (prec != null && (!forInit || this.type !== types$1._in)) {
    if (prec > minPrec) {
      var logical = this.type === types$1.logicalOR || this.type === types$1.logicalAND;
      var coalesce = this.type === types$1.coalesce;
      if (coalesce) {
        prec = types$1.logicalAND.binop;
      }
      var op = this.value;
      this.next();
      var startPos = this.start, startLoc = this.startLoc;
      var right = this.parseExprOp(this.parseMaybeUnary(null, false, false, forInit), startPos, startLoc, prec, forInit);
      var node = this.buildBinary(leftStartPos, leftStartLoc, left, right, op, logical || coalesce);
      if (logical && this.type === types$1.coalesce || coalesce && (this.type === types$1.logicalOR || this.type === types$1.logicalAND)) {
        this.raiseRecoverable(this.start, "Logical expressions and coalesce expressions cannot be mixed. Wrap either by parentheses");
      }
      return this.parseExprOp(node, leftStartPos, leftStartLoc, minPrec, forInit);
    }
  }
  return left;
};
pp$5.buildBinary = function(startPos, startLoc, left, right, op, logical) {
  if (right.type === "PrivateIdentifier") {
    this.raise(right.start, "Private identifier can only be left side of binary expression");
  }
  var node = this.startNodeAt(startPos, startLoc);
  node.left = left;
  node.operator = op;
  node.right = right;
  return this.finishNode(node, logical ? "LogicalExpression" : "BinaryExpression");
};
pp$5.parseMaybeUnary = function(refDestructuringErrors, sawUnary, incDec, forInit) {
  var startPos = this.start, startLoc = this.startLoc, expr;
  if (this.isContextual("await") && this.canAwait) {
    expr = this.parseAwait(forInit);
    sawUnary = true;
  } else if (this.type.prefix) {
    var node = this.startNode(), update = this.type === types$1.incDec;
    node.operator = this.value;
    node.prefix = true;
    this.next();
    node.argument = this.parseMaybeUnary(null, true, update, forInit);
    this.checkExpressionErrors(refDestructuringErrors, true);
    if (update) {
      this.checkLValSimple(node.argument);
    } else if (this.strict && node.operator === "delete" && isLocalVariableAccess(node.argument)) {
      this.raiseRecoverable(node.start, "Deleting local variable in strict mode");
    } else if (node.operator === "delete" && isPrivateFieldAccess(node.argument)) {
      this.raiseRecoverable(node.start, "Private fields can not be deleted");
    } else {
      sawUnary = true;
    }
    expr = this.finishNode(node, update ? "UpdateExpression" : "UnaryExpression");
  } else if (!sawUnary && this.type === types$1.privateId) {
    if ((forInit || this.privateNameStack.length === 0) && this.options.checkPrivateFields) {
      this.unexpected();
    }
    expr = this.parsePrivateIdent();
    if (this.type !== types$1._in) {
      this.unexpected();
    }
  } else {
    expr = this.parseExprSubscripts(refDestructuringErrors, forInit);
    if (this.checkExpressionErrors(refDestructuringErrors)) {
      return expr;
    }
    while (this.type.postfix && !this.canInsertSemicolon()) {
      var node$1 = this.startNodeAt(startPos, startLoc);
      node$1.operator = this.value;
      node$1.prefix = false;
      node$1.argument = expr;
      this.checkLValSimple(expr);
      this.next();
      expr = this.finishNode(node$1, "UpdateExpression");
    }
  }
  if (!incDec && this.eat(types$1.starstar)) {
    if (sawUnary) {
      this.unexpected(this.lastTokStart);
    } else {
      return this.buildBinary(startPos, startLoc, expr, this.parseMaybeUnary(null, false, false, forInit), "**", false);
    }
  } else {
    return expr;
  }
};
function isLocalVariableAccess(node) {
  return node.type === "Identifier" || node.type === "ParenthesizedExpression" && isLocalVariableAccess(node.expression);
}
function isPrivateFieldAccess(node) {
  return node.type === "MemberExpression" && node.property.type === "PrivateIdentifier" || node.type === "ChainExpression" && isPrivateFieldAccess(node.expression) || node.type === "ParenthesizedExpression" && isPrivateFieldAccess(node.expression);
}
pp$5.parseExprSubscripts = function(refDestructuringErrors, forInit) {
  var startPos = this.start, startLoc = this.startLoc;
  var expr = this.parseExprAtom(refDestructuringErrors, forInit);
  if (expr.type === "ArrowFunctionExpression" && this.input.slice(this.lastTokStart, this.lastTokEnd) !== ")") {
    return expr;
  }
  var result = this.parseSubscripts(expr, startPos, startLoc, false, forInit);
  if (refDestructuringErrors && result.type === "MemberExpression") {
    if (refDestructuringErrors.parenthesizedAssign >= result.start) {
      refDestructuringErrors.parenthesizedAssign = -1;
    }
    if (refDestructuringErrors.parenthesizedBind >= result.start) {
      refDestructuringErrors.parenthesizedBind = -1;
    }
    if (refDestructuringErrors.trailingComma >= result.start) {
      refDestructuringErrors.trailingComma = -1;
    }
  }
  return result;
};
pp$5.parseSubscripts = function(base, startPos, startLoc, noCalls, forInit) {
  var maybeAsyncArrow = this.options.ecmaVersion >= 8 && base.type === "Identifier" && base.name === "async" && this.lastTokEnd === base.end && !this.canInsertSemicolon() && base.end - base.start === 5 && this.potentialArrowAt === base.start;
  var optionalChained = false;
  while (true) {
    var element = this.parseSubscript(base, startPos, startLoc, noCalls, maybeAsyncArrow, optionalChained, forInit);
    if (element.optional) {
      optionalChained = true;
    }
    if (element === base || element.type === "ArrowFunctionExpression") {
      if (optionalChained) {
        var chainNode = this.startNodeAt(startPos, startLoc);
        chainNode.expression = element;
        element = this.finishNode(chainNode, "ChainExpression");
      }
      return element;
    }
    base = element;
  }
};
pp$5.shouldParseAsyncArrow = function() {
  return !this.canInsertSemicolon() && this.eat(types$1.arrow);
};
pp$5.parseSubscriptAsyncArrow = function(startPos, startLoc, exprList, forInit) {
  return this.parseArrowExpression(this.startNodeAt(startPos, startLoc), exprList, true, forInit);
};
pp$5.parseSubscript = function(base, startPos, startLoc, noCalls, maybeAsyncArrow, optionalChained, forInit) {
  var optionalSupported = this.options.ecmaVersion >= 11;
  var optional = optionalSupported && this.eat(types$1.questionDot);
  if (noCalls && optional) {
    this.raise(this.lastTokStart, "Optional chaining cannot appear in the callee of new expressions");
  }
  var computed = this.eat(types$1.bracketL);
  if (computed || optional && this.type !== types$1.parenL && this.type !== types$1.backQuote || this.eat(types$1.dot)) {
    var node = this.startNodeAt(startPos, startLoc);
    node.object = base;
    if (computed) {
      node.property = this.parseExpression();
      this.expect(types$1.bracketR);
    } else if (this.type === types$1.privateId && base.type !== "Super") {
      node.property = this.parsePrivateIdent();
    } else {
      node.property = this.parseIdent(this.options.allowReserved !== "never");
    }
    node.computed = !!computed;
    if (optionalSupported) {
      node.optional = optional;
    }
    base = this.finishNode(node, "MemberExpression");
  } else if (!noCalls && this.eat(types$1.parenL)) {
    var refDestructuringErrors = new DestructuringErrors(), oldYieldPos = this.yieldPos, oldAwaitPos = this.awaitPos, oldAwaitIdentPos = this.awaitIdentPos;
    this.yieldPos = 0;
    this.awaitPos = 0;
    this.awaitIdentPos = 0;
    var exprList = this.parseExprList(types$1.parenR, this.options.ecmaVersion >= 8, false, refDestructuringErrors);
    if (maybeAsyncArrow && !optional && this.shouldParseAsyncArrow()) {
      this.checkPatternErrors(refDestructuringErrors, false);
      this.checkYieldAwaitInDefaultParams();
      if (this.awaitIdentPos > 0) {
        this.raise(this.awaitIdentPos, "Cannot use 'await' as identifier inside an async function");
      }
      this.yieldPos = oldYieldPos;
      this.awaitPos = oldAwaitPos;
      this.awaitIdentPos = oldAwaitIdentPos;
      return this.parseSubscriptAsyncArrow(startPos, startLoc, exprList, forInit);
    }
    this.checkExpressionErrors(refDestructuringErrors, true);
    this.yieldPos = oldYieldPos || this.yieldPos;
    this.awaitPos = oldAwaitPos || this.awaitPos;
    this.awaitIdentPos = oldAwaitIdentPos || this.awaitIdentPos;
    var node$1 = this.startNodeAt(startPos, startLoc);
    node$1.callee = base;
    node$1.arguments = exprList;
    if (optionalSupported) {
      node$1.optional = optional;
    }
    base = this.finishNode(node$1, "CallExpression");
  } else if (this.type === types$1.backQuote) {
    if (optional || optionalChained) {
      this.raise(this.start, "Optional chaining cannot appear in the tag of tagged template expressions");
    }
    var node$2 = this.startNodeAt(startPos, startLoc);
    node$2.tag = base;
    node$2.quasi = this.parseTemplate({ isTagged: true });
    base = this.finishNode(node$2, "TaggedTemplateExpression");
  }
  return base;
};
pp$5.parseExprAtom = function(refDestructuringErrors, forInit, forNew) {
  if (this.type === types$1.slash) {
    this.readRegexp();
  }
  var node, canBeArrow = this.potentialArrowAt === this.start;
  switch (this.type) {
    case types$1._super:
      if (!this.allowSuper) {
        this.raise(this.start, "'super' keyword outside a method");
      }
      node = this.startNode();
      this.next();
      if (this.type === types$1.parenL && !this.allowDirectSuper) {
        this.raise(node.start, "super() call outside constructor of a subclass");
      }
      if (this.type !== types$1.dot && this.type !== types$1.bracketL && this.type !== types$1.parenL) {
        this.unexpected();
      }
      return this.finishNode(node, "Super");
    case types$1._this:
      node = this.startNode();
      this.next();
      return this.finishNode(node, "ThisExpression");
    case types$1.name:
      var startPos = this.start, startLoc = this.startLoc, containsEsc = this.containsEsc;
      var id = this.parseIdent(false);
      if (this.options.ecmaVersion >= 8 && !containsEsc && id.name === "async" && !this.canInsertSemicolon() && this.eat(types$1._function)) {
        this.overrideContext(types.f_expr);
        return this.parseFunction(this.startNodeAt(startPos, startLoc), 0, false, true, forInit);
      }
      if (canBeArrow && !this.canInsertSemicolon()) {
        if (this.eat(types$1.arrow)) {
          return this.parseArrowExpression(this.startNodeAt(startPos, startLoc), [id], false, forInit);
        }
        if (this.options.ecmaVersion >= 8 && id.name === "async" && this.type === types$1.name && !containsEsc && (!this.potentialArrowInForAwait || this.value !== "of" || this.containsEsc)) {
          id = this.parseIdent(false);
          if (this.canInsertSemicolon() || !this.eat(types$1.arrow)) {
            this.unexpected();
          }
          return this.parseArrowExpression(this.startNodeAt(startPos, startLoc), [id], true, forInit);
        }
      }
      return id;
    case types$1.regexp:
      var value = this.value;
      node = this.parseLiteral(value.value);
      node.regex = { pattern: value.pattern, flags: value.flags };
      return node;
    case types$1.num:
    case types$1.string:
      return this.parseLiteral(this.value);
    case types$1._null:
    case types$1._true:
    case types$1._false:
      node = this.startNode();
      node.value = this.type === types$1._null ? null : this.type === types$1._true;
      node.raw = this.type.keyword;
      this.next();
      return this.finishNode(node, "Literal");
    case types$1.parenL:
      var start = this.start, expr = this.parseParenAndDistinguishExpression(canBeArrow, forInit);
      if (refDestructuringErrors) {
        if (refDestructuringErrors.parenthesizedAssign < 0 && !this.isSimpleAssignTarget(expr)) {
          refDestructuringErrors.parenthesizedAssign = start;
        }
        if (refDestructuringErrors.parenthesizedBind < 0) {
          refDestructuringErrors.parenthesizedBind = start;
        }
      }
      return expr;
    case types$1.bracketL:
      node = this.startNode();
      this.next();
      node.elements = this.parseExprList(types$1.bracketR, true, true, refDestructuringErrors);
      return this.finishNode(node, "ArrayExpression");
    case types$1.braceL:
      this.overrideContext(types.b_expr);
      return this.parseObj(false, refDestructuringErrors);
    case types$1._function:
      node = this.startNode();
      this.next();
      return this.parseFunction(node, 0);
    case types$1._class:
      return this.parseClass(this.startNode(), false);
    case types$1._new:
      return this.parseNew();
    case types$1.backQuote:
      return this.parseTemplate();
    case types$1._import:
      if (this.options.ecmaVersion >= 11) {
        return this.parseExprImport(forNew);
      } else {
        return this.unexpected();
      }
    default:
      return this.parseExprAtomDefault();
  }
};
pp$5.parseExprAtomDefault = function() {
  this.unexpected();
};
pp$5.parseExprImport = function(forNew) {
  var node = this.startNode();
  if (this.containsEsc) {
    this.raiseRecoverable(this.start, "Escape sequence in keyword import");
  }
  this.next();
  if (this.type === types$1.parenL && !forNew) {
    return this.parseDynamicImport(node);
  } else if (this.type === types$1.dot) {
    var meta = this.startNodeAt(node.start, node.loc && node.loc.start);
    meta.name = "import";
    node.meta = this.finishNode(meta, "Identifier");
    return this.parseImportMeta(node);
  } else {
    this.unexpected();
  }
};
pp$5.parseDynamicImport = function(node) {
  this.next();
  node.source = this.parseMaybeAssign();
  if (this.options.ecmaVersion >= 16) {
    if (!this.eat(types$1.parenR)) {
      this.expect(types$1.comma);
      if (!this.afterTrailingComma(types$1.parenR)) {
        node.options = this.parseMaybeAssign();
        if (!this.eat(types$1.parenR)) {
          this.expect(types$1.comma);
          if (!this.afterTrailingComma(types$1.parenR)) {
            this.unexpected();
          }
        }
      } else {
        node.options = null;
      }
    } else {
      node.options = null;
    }
  } else {
    if (!this.eat(types$1.parenR)) {
      var errorPos = this.start;
      if (this.eat(types$1.comma) && this.eat(types$1.parenR)) {
        this.raiseRecoverable(errorPos, "Trailing comma is not allowed in import()");
      } else {
        this.unexpected(errorPos);
      }
    }
  }
  return this.finishNode(node, "ImportExpression");
};
pp$5.parseImportMeta = function(node) {
  this.next();
  var containsEsc = this.containsEsc;
  node.property = this.parseIdent(true);
  if (node.property.name !== "meta") {
    this.raiseRecoverable(node.property.start, "The only valid meta property for import is 'import.meta'");
  }
  if (containsEsc) {
    this.raiseRecoverable(node.start, "'import.meta' must not contain escaped characters");
  }
  if (this.options.sourceType !== "module" && !this.options.allowImportExportEverywhere) {
    this.raiseRecoverable(node.start, "Cannot use 'import.meta' outside a module");
  }
  return this.finishNode(node, "MetaProperty");
};
pp$5.parseLiteral = function(value) {
  var node = this.startNode();
  node.value = value;
  node.raw = this.input.slice(this.start, this.end);
  if (node.raw.charCodeAt(node.raw.length - 1) === 110) {
    node.bigint = node.value != null ? node.value.toString() : node.raw.slice(0, -1).replace(/_/g, "");
  }
  this.next();
  return this.finishNode(node, "Literal");
};
pp$5.parseParenExpression = function() {
  this.expect(types$1.parenL);
  var val = this.parseExpression();
  this.expect(types$1.parenR);
  return val;
};
pp$5.shouldParseArrow = function(exprList) {
  return !this.canInsertSemicolon();
};
pp$5.parseParenAndDistinguishExpression = function(canBeArrow, forInit) {
  var startPos = this.start, startLoc = this.startLoc, val, allowTrailingComma = this.options.ecmaVersion >= 8;
  if (this.options.ecmaVersion >= 6) {
    this.next();
    var innerStartPos = this.start, innerStartLoc = this.startLoc;
    var exprList = [], first = true, lastIsComma = false;
    var refDestructuringErrors = new DestructuringErrors(), oldYieldPos = this.yieldPos, oldAwaitPos = this.awaitPos, spreadStart;
    this.yieldPos = 0;
    this.awaitPos = 0;
    while (this.type !== types$1.parenR) {
      first ? first = false : this.expect(types$1.comma);
      if (allowTrailingComma && this.afterTrailingComma(types$1.parenR, true)) {
        lastIsComma = true;
        break;
      } else if (this.type === types$1.ellipsis) {
        spreadStart = this.start;
        exprList.push(this.parseParenItem(this.parseRestBinding()));
        if (this.type === types$1.comma) {
          this.raiseRecoverable(
            this.start,
            "Comma is not permitted after the rest element"
          );
        }
        break;
      } else {
        exprList.push(this.parseMaybeAssign(false, refDestructuringErrors, this.parseParenItem));
      }
    }
    var innerEndPos = this.lastTokEnd, innerEndLoc = this.lastTokEndLoc;
    this.expect(types$1.parenR);
    if (canBeArrow && this.shouldParseArrow(exprList) && this.eat(types$1.arrow)) {
      this.checkPatternErrors(refDestructuringErrors, false);
      this.checkYieldAwaitInDefaultParams();
      this.yieldPos = oldYieldPos;
      this.awaitPos = oldAwaitPos;
      return this.parseParenArrowList(startPos, startLoc, exprList, forInit);
    }
    if (!exprList.length || lastIsComma) {
      this.unexpected(this.lastTokStart);
    }
    if (spreadStart) {
      this.unexpected(spreadStart);
    }
    this.checkExpressionErrors(refDestructuringErrors, true);
    this.yieldPos = oldYieldPos || this.yieldPos;
    this.awaitPos = oldAwaitPos || this.awaitPos;
    if (exprList.length > 1) {
      val = this.startNodeAt(innerStartPos, innerStartLoc);
      val.expressions = exprList;
      this.finishNodeAt(val, "SequenceExpression", innerEndPos, innerEndLoc);
    } else {
      val = exprList[0];
    }
  } else {
    val = this.parseParenExpression();
  }
  if (this.options.preserveParens) {
    var par = this.startNodeAt(startPos, startLoc);
    par.expression = val;
    return this.finishNode(par, "ParenthesizedExpression");
  } else {
    return val;
  }
};
pp$5.parseParenItem = function(item) {
  return item;
};
pp$5.parseParenArrowList = function(startPos, startLoc, exprList, forInit) {
  return this.parseArrowExpression(this.startNodeAt(startPos, startLoc), exprList, false, forInit);
};
var empty = [];
pp$5.parseNew = function() {
  if (this.containsEsc) {
    this.raiseRecoverable(this.start, "Escape sequence in keyword new");
  }
  var node = this.startNode();
  this.next();
  if (this.options.ecmaVersion >= 6 && this.type === types$1.dot) {
    var meta = this.startNodeAt(node.start, node.loc && node.loc.start);
    meta.name = "new";
    node.meta = this.finishNode(meta, "Identifier");
    this.next();
    var containsEsc = this.containsEsc;
    node.property = this.parseIdent(true);
    if (node.property.name !== "target") {
      this.raiseRecoverable(node.property.start, "The only valid meta property for new is 'new.target'");
    }
    if (containsEsc) {
      this.raiseRecoverable(node.start, "'new.target' must not contain escaped characters");
    }
    if (!this.allowNewDotTarget) {
      this.raiseRecoverable(node.start, "'new.target' can only be used in functions and class static block");
    }
    return this.finishNode(node, "MetaProperty");
  }
  var startPos = this.start, startLoc = this.startLoc;
  node.callee = this.parseSubscripts(this.parseExprAtom(null, false, true), startPos, startLoc, true, false);
  if (this.eat(types$1.parenL)) {
    node.arguments = this.parseExprList(types$1.parenR, this.options.ecmaVersion >= 8, false);
  } else {
    node.arguments = empty;
  }
  return this.finishNode(node, "NewExpression");
};
pp$5.parseTemplateElement = function(ref2) {
  var isTagged = ref2.isTagged;
  var elem = this.startNode();
  if (this.type === types$1.invalidTemplate) {
    if (!isTagged) {
      this.raiseRecoverable(this.start, "Bad escape sequence in untagged template literal");
    }
    elem.value = {
      raw: this.value.replace(/\r\n?/g, "\n"),
      cooked: null
    };
  } else {
    elem.value = {
      raw: this.input.slice(this.start, this.end).replace(/\r\n?/g, "\n"),
      cooked: this.value
    };
  }
  this.next();
  elem.tail = this.type === types$1.backQuote;
  return this.finishNode(elem, "TemplateElement");
};
pp$5.parseTemplate = function(ref2) {
  if (ref2 === void 0) ref2 = {};
  var isTagged = ref2.isTagged;
  if (isTagged === void 0) isTagged = false;
  var node = this.startNode();
  this.next();
  node.expressions = [];
  var curElt = this.parseTemplateElement({ isTagged });
  node.quasis = [curElt];
  while (!curElt.tail) {
    if (this.type === types$1.eof) {
      this.raise(this.pos, "Unterminated template literal");
    }
    this.expect(types$1.dollarBraceL);
    node.expressions.push(this.parseExpression());
    this.expect(types$1.braceR);
    node.quasis.push(curElt = this.parseTemplateElement({ isTagged }));
  }
  this.next();
  return this.finishNode(node, "TemplateLiteral");
};
pp$5.isAsyncProp = function(prop) {
  return !prop.computed && prop.key.type === "Identifier" && prop.key.name === "async" && (this.type === types$1.name || this.type === types$1.num || this.type === types$1.string || this.type === types$1.bracketL || this.type.keyword || this.options.ecmaVersion >= 9 && this.type === types$1.star) && !lineBreak.test(this.input.slice(this.lastTokEnd, this.start));
};
pp$5.parseObj = function(isPattern, refDestructuringErrors) {
  var node = this.startNode(), first = true, propHash = {};
  node.properties = [];
  this.next();
  while (!this.eat(types$1.braceR)) {
    if (!first) {
      this.expect(types$1.comma);
      if (this.options.ecmaVersion >= 5 && this.afterTrailingComma(types$1.braceR)) {
        break;
      }
    } else {
      first = false;
    }
    var prop = this.parseProperty(isPattern, refDestructuringErrors);
    if (!isPattern) {
      this.checkPropClash(prop, propHash, refDestructuringErrors);
    }
    node.properties.push(prop);
  }
  return this.finishNode(node, isPattern ? "ObjectPattern" : "ObjectExpression");
};
pp$5.parseProperty = function(isPattern, refDestructuringErrors) {
  var prop = this.startNode(), isGenerator, isAsync, startPos, startLoc;
  if (this.options.ecmaVersion >= 9 && this.eat(types$1.ellipsis)) {
    if (isPattern) {
      prop.argument = this.parseIdent(false);
      if (this.type === types$1.comma) {
        this.raiseRecoverable(this.start, "Comma is not permitted after the rest element");
      }
      return this.finishNode(prop, "RestElement");
    }
    prop.argument = this.parseMaybeAssign(false, refDestructuringErrors);
    if (this.type === types$1.comma && refDestructuringErrors && refDestructuringErrors.trailingComma < 0) {
      refDestructuringErrors.trailingComma = this.start;
    }
    return this.finishNode(prop, "SpreadElement");
  }
  if (this.options.ecmaVersion >= 6) {
    prop.method = false;
    prop.shorthand = false;
    if (isPattern || refDestructuringErrors) {
      startPos = this.start;
      startLoc = this.startLoc;
    }
    if (!isPattern) {
      isGenerator = this.eat(types$1.star);
    }
  }
  var containsEsc = this.containsEsc;
  this.parsePropertyName(prop);
  if (!isPattern && !containsEsc && this.options.ecmaVersion >= 8 && !isGenerator && this.isAsyncProp(prop)) {
    isAsync = true;
    isGenerator = this.options.ecmaVersion >= 9 && this.eat(types$1.star);
    this.parsePropertyName(prop);
  } else {
    isAsync = false;
  }
  this.parsePropertyValue(prop, isPattern, isGenerator, isAsync, startPos, startLoc, refDestructuringErrors, containsEsc);
  return this.finishNode(prop, "Property");
};
pp$5.parseGetterSetter = function(prop) {
  var kind = prop.key.name;
  this.parsePropertyName(prop);
  prop.value = this.parseMethod(false);
  prop.kind = kind;
  var paramCount = prop.kind === "get" ? 0 : 1;
  if (prop.value.params.length !== paramCount) {
    var start = prop.value.start;
    if (prop.kind === "get") {
      this.raiseRecoverable(start, "getter should have no params");
    } else {
      this.raiseRecoverable(start, "setter should have exactly one param");
    }
  } else {
    if (prop.kind === "set" && prop.value.params[0].type === "RestElement") {
      this.raiseRecoverable(prop.value.params[0].start, "Setter cannot use rest params");
    }
  }
};
pp$5.parsePropertyValue = function(prop, isPattern, isGenerator, isAsync, startPos, startLoc, refDestructuringErrors, containsEsc) {
  if ((isGenerator || isAsync) && this.type === types$1.colon) {
    this.unexpected();
  }
  if (this.eat(types$1.colon)) {
    prop.value = isPattern ? this.parseMaybeDefault(this.start, this.startLoc) : this.parseMaybeAssign(false, refDestructuringErrors);
    prop.kind = "init";
  } else if (this.options.ecmaVersion >= 6 && this.type === types$1.parenL) {
    if (isPattern) {
      this.unexpected();
    }
    prop.method = true;
    prop.value = this.parseMethod(isGenerator, isAsync);
    prop.kind = "init";
  } else if (!isPattern && !containsEsc && this.options.ecmaVersion >= 5 && !prop.computed && prop.key.type === "Identifier" && (prop.key.name === "get" || prop.key.name === "set") && (this.type !== types$1.comma && this.type !== types$1.braceR && this.type !== types$1.eq)) {
    if (isGenerator || isAsync) {
      this.unexpected();
    }
    this.parseGetterSetter(prop);
  } else if (this.options.ecmaVersion >= 6 && !prop.computed && prop.key.type === "Identifier") {
    if (isGenerator || isAsync) {
      this.unexpected();
    }
    this.checkUnreserved(prop.key);
    if (prop.key.name === "await" && !this.awaitIdentPos) {
      this.awaitIdentPos = startPos;
    }
    if (isPattern) {
      prop.value = this.parseMaybeDefault(startPos, startLoc, this.copyNode(prop.key));
    } else if (this.type === types$1.eq && refDestructuringErrors) {
      if (refDestructuringErrors.shorthandAssign < 0) {
        refDestructuringErrors.shorthandAssign = this.start;
      }
      prop.value = this.parseMaybeDefault(startPos, startLoc, this.copyNode(prop.key));
    } else {
      prop.value = this.copyNode(prop.key);
    }
    prop.kind = "init";
    prop.shorthand = true;
  } else {
    this.unexpected();
  }
};
pp$5.parsePropertyName = function(prop) {
  if (this.options.ecmaVersion >= 6) {
    if (this.eat(types$1.bracketL)) {
      prop.computed = true;
      prop.key = this.parseMaybeAssign();
      this.expect(types$1.bracketR);
      return prop.key;
    } else {
      prop.computed = false;
    }
  }
  return prop.key = this.type === types$1.num || this.type === types$1.string ? this.parseExprAtom() : this.parseIdent(this.options.allowReserved !== "never");
};
pp$5.initFunction = function(node) {
  node.id = null;
  if (this.options.ecmaVersion >= 6) {
    node.generator = node.expression = false;
  }
  if (this.options.ecmaVersion >= 8) {
    node.async = false;
  }
};
pp$5.parseMethod = function(isGenerator, isAsync, allowDirectSuper) {
  var node = this.startNode(), oldYieldPos = this.yieldPos, oldAwaitPos = this.awaitPos, oldAwaitIdentPos = this.awaitIdentPos;
  this.initFunction(node);
  if (this.options.ecmaVersion >= 6) {
    node.generator = isGenerator;
  }
  if (this.options.ecmaVersion >= 8) {
    node.async = !!isAsync;
  }
  this.yieldPos = 0;
  this.awaitPos = 0;
  this.awaitIdentPos = 0;
  this.enterScope(functionFlags(isAsync, node.generator) | SCOPE_SUPER | (allowDirectSuper ? SCOPE_DIRECT_SUPER : 0));
  this.expect(types$1.parenL);
  node.params = this.parseBindingList(types$1.parenR, false, this.options.ecmaVersion >= 8);
  this.checkYieldAwaitInDefaultParams();
  this.parseFunctionBody(node, false, true, false);
  this.yieldPos = oldYieldPos;
  this.awaitPos = oldAwaitPos;
  this.awaitIdentPos = oldAwaitIdentPos;
  return this.finishNode(node, "FunctionExpression");
};
pp$5.parseArrowExpression = function(node, params, isAsync, forInit) {
  var oldYieldPos = this.yieldPos, oldAwaitPos = this.awaitPos, oldAwaitIdentPos = this.awaitIdentPos;
  this.enterScope(functionFlags(isAsync, false) | SCOPE_ARROW);
  this.initFunction(node);
  if (this.options.ecmaVersion >= 8) {
    node.async = !!isAsync;
  }
  this.yieldPos = 0;
  this.awaitPos = 0;
  this.awaitIdentPos = 0;
  node.params = this.toAssignableList(params, true);
  this.parseFunctionBody(node, true, false, forInit);
  this.yieldPos = oldYieldPos;
  this.awaitPos = oldAwaitPos;
  this.awaitIdentPos = oldAwaitIdentPos;
  return this.finishNode(node, "ArrowFunctionExpression");
};
pp$5.parseFunctionBody = function(node, isArrowFunction, isMethod, forInit) {
  var isExpression = isArrowFunction && this.type !== types$1.braceL;
  var oldStrict = this.strict, useStrict = false;
  if (isExpression) {
    node.body = this.parseMaybeAssign(forInit);
    node.expression = true;
    this.checkParams(node, false);
  } else {
    var nonSimple = this.options.ecmaVersion >= 7 && !this.isSimpleParamList(node.params);
    if (!oldStrict || nonSimple) {
      useStrict = this.strictDirective(this.end);
      if (useStrict && nonSimple) {
        this.raiseRecoverable(node.start, "Illegal 'use strict' directive in function with non-simple parameter list");
      }
    }
    var oldLabels = this.labels;
    this.labels = [];
    if (useStrict) {
      this.strict = true;
    }
    this.checkParams(node, !oldStrict && !useStrict && !isArrowFunction && !isMethod && this.isSimpleParamList(node.params));
    if (this.strict && node.id) {
      this.checkLValSimple(node.id, BIND_OUTSIDE);
    }
    node.body = this.parseBlock(false, void 0, useStrict && !oldStrict);
    node.expression = false;
    this.adaptDirectivePrologue(node.body.body);
    this.labels = oldLabels;
  }
  this.exitScope();
};
pp$5.isSimpleParamList = function(params) {
  for (var i2 = 0, list3 = params; i2 < list3.length; i2 += 1) {
    var param = list3[i2];
    if (param.type !== "Identifier") {
      return false;
    }
  }
  return true;
};
pp$5.checkParams = function(node, allowDuplicates) {
  var nameHash = /* @__PURE__ */ Object.create(null);
  for (var i2 = 0, list3 = node.params; i2 < list3.length; i2 += 1) {
    var param = list3[i2];
    this.checkLValInnerPattern(param, BIND_VAR, allowDuplicates ? null : nameHash);
  }
};
pp$5.parseExprList = function(close, allowTrailingComma, allowEmpty, refDestructuringErrors) {
  var elts = [], first = true;
  while (!this.eat(close)) {
    if (!first) {
      this.expect(types$1.comma);
      if (allowTrailingComma && this.afterTrailingComma(close)) {
        break;
      }
    } else {
      first = false;
    }
    var elt = void 0;
    if (allowEmpty && this.type === types$1.comma) {
      elt = null;
    } else if (this.type === types$1.ellipsis) {
      elt = this.parseSpread(refDestructuringErrors);
      if (refDestructuringErrors && this.type === types$1.comma && refDestructuringErrors.trailingComma < 0) {
        refDestructuringErrors.trailingComma = this.start;
      }
    } else {
      elt = this.parseMaybeAssign(false, refDestructuringErrors);
    }
    elts.push(elt);
  }
  return elts;
};
pp$5.checkUnreserved = function(ref2) {
  var start = ref2.start;
  var end = ref2.end;
  var name = ref2.name;
  if (this.inGenerator && name === "yield") {
    this.raiseRecoverable(start, "Cannot use 'yield' as identifier inside a generator");
  }
  if (this.inAsync && name === "await") {
    this.raiseRecoverable(start, "Cannot use 'await' as identifier inside an async function");
  }
  if (!(this.currentThisScope().flags & SCOPE_VAR) && name === "arguments") {
    this.raiseRecoverable(start, "Cannot use 'arguments' in class field initializer");
  }
  if (this.inClassStaticBlock && (name === "arguments" || name === "await")) {
    this.raise(start, "Cannot use " + name + " in class static initialization block");
  }
  if (this.keywords.test(name)) {
    this.raise(start, "Unexpected keyword '" + name + "'");
  }
  if (this.options.ecmaVersion < 6 && this.input.slice(start, end).indexOf("\\") !== -1) {
    return;
  }
  var re = this.strict ? this.reservedWordsStrict : this.reservedWords;
  if (re.test(name)) {
    if (!this.inAsync && name === "await") {
      this.raiseRecoverable(start, "Cannot use keyword 'await' outside an async function");
    }
    this.raiseRecoverable(start, "The keyword '" + name + "' is reserved");
  }
};
pp$5.parseIdent = function(liberal) {
  var node = this.parseIdentNode();
  this.next(!!liberal);
  this.finishNode(node, "Identifier");
  if (!liberal) {
    this.checkUnreserved(node);
    if (node.name === "await" && !this.awaitIdentPos) {
      this.awaitIdentPos = node.start;
    }
  }
  return node;
};
pp$5.parseIdentNode = function() {
  var node = this.startNode();
  if (this.type === types$1.name) {
    node.name = this.value;
  } else if (this.type.keyword) {
    node.name = this.type.keyword;
    if ((node.name === "class" || node.name === "function") && (this.lastTokEnd !== this.lastTokStart + 1 || this.input.charCodeAt(this.lastTokStart) !== 46)) {
      this.context.pop();
    }
    this.type = types$1.name;
  } else {
    this.unexpected();
  }
  return node;
};
pp$5.parsePrivateIdent = function() {
  var node = this.startNode();
  if (this.type === types$1.privateId) {
    node.name = this.value;
  } else {
    this.unexpected();
  }
  this.next();
  this.finishNode(node, "PrivateIdentifier");
  if (this.options.checkPrivateFields) {
    if (this.privateNameStack.length === 0) {
      this.raise(node.start, "Private field '#" + node.name + "' must be declared in an enclosing class");
    } else {
      this.privateNameStack[this.privateNameStack.length - 1].used.push(node);
    }
  }
  return node;
};
pp$5.parseYield = function(forInit) {
  if (!this.yieldPos) {
    this.yieldPos = this.start;
  }
  var node = this.startNode();
  this.next();
  if (this.type === types$1.semi || this.canInsertSemicolon() || this.type !== types$1.star && !this.type.startsExpr) {
    node.delegate = false;
    node.argument = null;
  } else {
    node.delegate = this.eat(types$1.star);
    node.argument = this.parseMaybeAssign(forInit);
  }
  return this.finishNode(node, "YieldExpression");
};
pp$5.parseAwait = function(forInit) {
  if (!this.awaitPos) {
    this.awaitPos = this.start;
  }
  var node = this.startNode();
  this.next();
  node.argument = this.parseMaybeUnary(null, true, false, forInit);
  return this.finishNode(node, "AwaitExpression");
};
var pp$4 = Parser.prototype;
pp$4.raise = function(pos, message) {
  var loc = getLineInfo(this.input, pos);
  message += " (" + loc.line + ":" + loc.column + ")";
  if (this.sourceFile) {
    message += " in " + this.sourceFile;
  }
  var err = new SyntaxError(message);
  err.pos = pos;
  err.loc = loc;
  err.raisedAt = this.pos;
  throw err;
};
pp$4.raiseRecoverable = pp$4.raise;
pp$4.curPosition = function() {
  if (this.options.locations) {
    return new Position(this.curLine, this.pos - this.lineStart);
  }
};
var pp$3 = Parser.prototype;
var Scope = function Scope2(flags) {
  this.flags = flags;
  this.var = [];
  this.lexical = [];
  this.functions = [];
};
pp$3.enterScope = function(flags) {
  this.scopeStack.push(new Scope(flags));
};
pp$3.exitScope = function() {
  this.scopeStack.pop();
};
pp$3.treatFunctionsAsVarInScope = function(scope) {
  return scope.flags & SCOPE_FUNCTION || !this.inModule && scope.flags & SCOPE_TOP;
};
pp$3.declareName = function(name, bindingType, pos) {
  var redeclared = false;
  if (bindingType === BIND_LEXICAL) {
    var scope = this.currentScope();
    redeclared = scope.lexical.indexOf(name) > -1 || scope.functions.indexOf(name) > -1 || scope.var.indexOf(name) > -1;
    scope.lexical.push(name);
    if (this.inModule && scope.flags & SCOPE_TOP) {
      delete this.undefinedExports[name];
    }
  } else if (bindingType === BIND_SIMPLE_CATCH) {
    var scope$1 = this.currentScope();
    scope$1.lexical.push(name);
  } else if (bindingType === BIND_FUNCTION) {
    var scope$2 = this.currentScope();
    if (this.treatFunctionsAsVar) {
      redeclared = scope$2.lexical.indexOf(name) > -1;
    } else {
      redeclared = scope$2.lexical.indexOf(name) > -1 || scope$2.var.indexOf(name) > -1;
    }
    scope$2.functions.push(name);
  } else {
    for (var i2 = this.scopeStack.length - 1; i2 >= 0; --i2) {
      var scope$3 = this.scopeStack[i2];
      if (scope$3.lexical.indexOf(name) > -1 && !(scope$3.flags & SCOPE_SIMPLE_CATCH && scope$3.lexical[0] === name) || !this.treatFunctionsAsVarInScope(scope$3) && scope$3.functions.indexOf(name) > -1) {
        redeclared = true;
        break;
      }
      scope$3.var.push(name);
      if (this.inModule && scope$3.flags & SCOPE_TOP) {
        delete this.undefinedExports[name];
      }
      if (scope$3.flags & SCOPE_VAR) {
        break;
      }
    }
  }
  if (redeclared) {
    this.raiseRecoverable(pos, "Identifier '" + name + "' has already been declared");
  }
};
pp$3.checkLocalExport = function(id) {
  if (this.scopeStack[0].lexical.indexOf(id.name) === -1 && this.scopeStack[0].var.indexOf(id.name) === -1) {
    this.undefinedExports[id.name] = id;
  }
};
pp$3.currentScope = function() {
  return this.scopeStack[this.scopeStack.length - 1];
};
pp$3.currentVarScope = function() {
  for (var i2 = this.scopeStack.length - 1; ; i2--) {
    var scope = this.scopeStack[i2];
    if (scope.flags & (SCOPE_VAR | SCOPE_CLASS_FIELD_INIT | SCOPE_CLASS_STATIC_BLOCK)) {
      return scope;
    }
  }
};
pp$3.currentThisScope = function() {
  for (var i2 = this.scopeStack.length - 1; ; i2--) {
    var scope = this.scopeStack[i2];
    if (scope.flags & (SCOPE_VAR | SCOPE_CLASS_FIELD_INIT | SCOPE_CLASS_STATIC_BLOCK) && !(scope.flags & SCOPE_ARROW)) {
      return scope;
    }
  }
};
var Node = function Node2(parser, pos, loc) {
  this.type = "";
  this.start = pos;
  this.end = 0;
  if (parser.options.locations) {
    this.loc = new SourceLocation(parser, loc);
  }
  if (parser.options.directSourceFile) {
    this.sourceFile = parser.options.directSourceFile;
  }
  if (parser.options.ranges) {
    this.range = [pos, 0];
  }
};
var pp$2 = Parser.prototype;
pp$2.startNode = function() {
  return new Node(this, this.start, this.startLoc);
};
pp$2.startNodeAt = function(pos, loc) {
  return new Node(this, pos, loc);
};
function finishNodeAt(node, type, pos, loc) {
  node.type = type;
  node.end = pos;
  if (this.options.locations) {
    node.loc.end = loc;
  }
  if (this.options.ranges) {
    node.range[1] = pos;
  }
  return node;
}
pp$2.finishNode = function(node, type) {
  return finishNodeAt.call(this, node, type, this.lastTokEnd, this.lastTokEndLoc);
};
pp$2.finishNodeAt = function(node, type, pos, loc) {
  return finishNodeAt.call(this, node, type, pos, loc);
};
pp$2.copyNode = function(node) {
  var newNode = new Node(this, node.start, this.startLoc);
  for (var prop in node) {
    newNode[prop] = node[prop];
  }
  return newNode;
};
var scriptValuesAddedInUnicode = "Gara Garay Gukh Gurung_Khema Hrkt Katakana_Or_Hiragana Kawi Kirat_Rai Krai Nag_Mundari Nagm Ol_Onal Onao Sunu Sunuwar Todhri Todr Tulu_Tigalari Tutg Unknown Zzzz";
var ecma9BinaryProperties = "ASCII ASCII_Hex_Digit AHex Alphabetic Alpha Any Assigned Bidi_Control Bidi_C Bidi_Mirrored Bidi_M Case_Ignorable CI Cased Changes_When_Casefolded CWCF Changes_When_Casemapped CWCM Changes_When_Lowercased CWL Changes_When_NFKC_Casefolded CWKCF Changes_When_Titlecased CWT Changes_When_Uppercased CWU Dash Default_Ignorable_Code_Point DI Deprecated Dep Diacritic Dia Emoji Emoji_Component Emoji_Modifier Emoji_Modifier_Base Emoji_Presentation Extender Ext Grapheme_Base Gr_Base Grapheme_Extend Gr_Ext Hex_Digit Hex IDS_Binary_Operator IDSB IDS_Trinary_Operator IDST ID_Continue IDC ID_Start IDS Ideographic Ideo Join_Control Join_C Logical_Order_Exception LOE Lowercase Lower Math Noncharacter_Code_Point NChar Pattern_Syntax Pat_Syn Pattern_White_Space Pat_WS Quotation_Mark QMark Radical Regional_Indicator RI Sentence_Terminal STerm Soft_Dotted SD Terminal_Punctuation Term Unified_Ideograph UIdeo Uppercase Upper Variation_Selector VS White_Space space XID_Continue XIDC XID_Start XIDS";
var ecma10BinaryProperties = ecma9BinaryProperties + " Extended_Pictographic";
var ecma11BinaryProperties = ecma10BinaryProperties;
var ecma12BinaryProperties = ecma11BinaryProperties + " EBase EComp EMod EPres ExtPict";
var ecma13BinaryProperties = ecma12BinaryProperties;
var ecma14BinaryProperties = ecma13BinaryProperties;
var unicodeBinaryProperties = {
  9: ecma9BinaryProperties,
  10: ecma10BinaryProperties,
  11: ecma11BinaryProperties,
  12: ecma12BinaryProperties,
  13: ecma13BinaryProperties,
  14: ecma14BinaryProperties
};
var ecma14BinaryPropertiesOfStrings = "Basic_Emoji Emoji_Keycap_Sequence RGI_Emoji_Modifier_Sequence RGI_Emoji_Flag_Sequence RGI_Emoji_Tag_Sequence RGI_Emoji_ZWJ_Sequence RGI_Emoji";
var unicodeBinaryPropertiesOfStrings = {
  9: "",
  10: "",
  11: "",
  12: "",
  13: "",
  14: ecma14BinaryPropertiesOfStrings
};
var unicodeGeneralCategoryValues = "Cased_Letter LC Close_Punctuation Pe Connector_Punctuation Pc Control Cc cntrl Currency_Symbol Sc Dash_Punctuation Pd Decimal_Number Nd digit Enclosing_Mark Me Final_Punctuation Pf Format Cf Initial_Punctuation Pi Letter L Letter_Number Nl Line_Separator Zl Lowercase_Letter Ll Mark M Combining_Mark Math_Symbol Sm Modifier_Letter Lm Modifier_Symbol Sk Nonspacing_Mark Mn Number N Open_Punctuation Ps Other C Other_Letter Lo Other_Number No Other_Punctuation Po Other_Symbol So Paragraph_Separator Zp Private_Use Co Punctuation P punct Separator Z Space_Separator Zs Spacing_Mark Mc Surrogate Cs Symbol S Titlecase_Letter Lt Unassigned Cn Uppercase_Letter Lu";
var ecma9ScriptValues = "Adlam Adlm Ahom Anatolian_Hieroglyphs Hluw Arabic Arab Armenian Armn Avestan Avst Balinese Bali Bamum Bamu Bassa_Vah Bass Batak Batk Bengali Beng Bhaiksuki Bhks Bopomofo Bopo Brahmi Brah Braille Brai Buginese Bugi Buhid Buhd Canadian_Aboriginal Cans Carian Cari Caucasian_Albanian Aghb Chakma Cakm Cham Cham Cherokee Cher Common Zyyy Coptic Copt Qaac Cuneiform Xsux Cypriot Cprt Cyrillic Cyrl Deseret Dsrt Devanagari Deva Duployan Dupl Egyptian_Hieroglyphs Egyp Elbasan Elba Ethiopic Ethi Georgian Geor Glagolitic Glag Gothic Goth Grantha Gran Greek Grek Gujarati Gujr Gurmukhi Guru Han Hani Hangul Hang Hanunoo Hano Hatran Hatr Hebrew Hebr Hiragana Hira Imperial_Aramaic Armi Inherited Zinh Qaai Inscriptional_Pahlavi Phli Inscriptional_Parthian Prti Javanese Java Kaithi Kthi Kannada Knda Katakana Kana Kayah_Li Kali Kharoshthi Khar Khmer Khmr Khojki Khoj Khudawadi Sind Lao Laoo Latin Latn Lepcha Lepc Limbu Limb Linear_A Lina Linear_B Linb Lisu Lisu Lycian Lyci Lydian Lydi Mahajani Mahj Malayalam Mlym Mandaic Mand Manichaean Mani Marchen Marc Masaram_Gondi Gonm Meetei_Mayek Mtei Mende_Kikakui Mend Meroitic_Cursive Merc Meroitic_Hieroglyphs Mero Miao Plrd Modi Mongolian Mong Mro Mroo Multani Mult Myanmar Mymr Nabataean Nbat New_Tai_Lue Talu Newa Newa Nko Nkoo Nushu Nshu Ogham Ogam Ol_Chiki Olck Old_Hungarian Hung Old_Italic Ital Old_North_Arabian Narb Old_Permic Perm Old_Persian Xpeo Old_South_Arabian Sarb Old_Turkic Orkh Oriya Orya Osage Osge Osmanya Osma Pahawh_Hmong Hmng Palmyrene Palm Pau_Cin_Hau Pauc Phags_Pa Phag Phoenician Phnx Psalter_Pahlavi Phlp Rejang Rjng Runic Runr Samaritan Samr Saurashtra Saur Sharada Shrd Shavian Shaw Siddham Sidd SignWriting Sgnw Sinhala Sinh Sora_Sompeng Sora Soyombo Soyo Sundanese Sund Syloti_Nagri Sylo Syriac Syrc Tagalog Tglg Tagbanwa Tagb Tai_Le Tale Tai_Tham Lana Tai_Viet Tavt Takri Takr Tamil Taml Tangut Tang Telugu Telu Thaana Thaa Thai Thai Tibetan Tibt Tifinagh Tfng Tirhuta Tirh Ugaritic Ugar Vai Vaii Warang_Citi Wara Yi Yiii Zanabazar_Square Zanb";
var ecma10ScriptValues = ecma9ScriptValues + " Dogra Dogr Gunjala_Gondi Gong Hanifi_Rohingya Rohg Makasar Maka Medefaidrin Medf Old_Sogdian Sogo Sogdian Sogd";
var ecma11ScriptValues = ecma10ScriptValues + " Elymaic Elym Nandinagari Nand Nyiakeng_Puachue_Hmong Hmnp Wancho Wcho";
var ecma12ScriptValues = ecma11ScriptValues + " Chorasmian Chrs Diak Dives_Akuru Khitan_Small_Script Kits Yezi Yezidi";
var ecma13ScriptValues = ecma12ScriptValues + " Cypro_Minoan Cpmn Old_Uyghur Ougr Tangsa Tnsa Toto Vithkuqi Vith";
var ecma14ScriptValues = ecma13ScriptValues + " " + scriptValuesAddedInUnicode;
var unicodeScriptValues = {
  9: ecma9ScriptValues,
  10: ecma10ScriptValues,
  11: ecma11ScriptValues,
  12: ecma12ScriptValues,
  13: ecma13ScriptValues,
  14: ecma14ScriptValues
};
var data = {};
function buildUnicodeData(ecmaVersion2) {
  var d = data[ecmaVersion2] = {
    binary: wordsRegexp(unicodeBinaryProperties[ecmaVersion2] + " " + unicodeGeneralCategoryValues),
    binaryOfStrings: wordsRegexp(unicodeBinaryPropertiesOfStrings[ecmaVersion2]),
    nonBinary: {
      General_Category: wordsRegexp(unicodeGeneralCategoryValues),
      Script: wordsRegexp(unicodeScriptValues[ecmaVersion2])
    }
  };
  d.nonBinary.Script_Extensions = d.nonBinary.Script;
  d.nonBinary.gc = d.nonBinary.General_Category;
  d.nonBinary.sc = d.nonBinary.Script;
  d.nonBinary.scx = d.nonBinary.Script_Extensions;
}
for (i = 0, list2 = [9, 10, 11, 12, 13, 14]; i < list2.length; i += 1) {
  ecmaVersion = list2[i];
  buildUnicodeData(ecmaVersion);
}
var ecmaVersion;
var i;
var list2;
var pp$1 = Parser.prototype;
var BranchID = function BranchID2(parent, base) {
  this.parent = parent;
  this.base = base || this;
};
BranchID.prototype.separatedFrom = function separatedFrom(alt) {
  for (var self = this; self; self = self.parent) {
    for (var other = alt; other; other = other.parent) {
      if (self.base === other.base && self !== other) {
        return true;
      }
    }
  }
  return false;
};
BranchID.prototype.sibling = function sibling() {
  return new BranchID(this.parent, this.base);
};
var RegExpValidationState = function RegExpValidationState2(parser) {
  this.parser = parser;
  this.validFlags = "gim" + (parser.options.ecmaVersion >= 6 ? "uy" : "") + (parser.options.ecmaVersion >= 9 ? "s" : "") + (parser.options.ecmaVersion >= 13 ? "d" : "") + (parser.options.ecmaVersion >= 15 ? "v" : "");
  this.unicodeProperties = data[parser.options.ecmaVersion >= 14 ? 14 : parser.options.ecmaVersion];
  this.source = "";
  this.flags = "";
  this.start = 0;
  this.switchU = false;
  this.switchV = false;
  this.switchN = false;
  this.pos = 0;
  this.lastIntValue = 0;
  this.lastStringValue = "";
  this.lastAssertionIsQuantifiable = false;
  this.numCapturingParens = 0;
  this.maxBackReference = 0;
  this.groupNames = /* @__PURE__ */ Object.create(null);
  this.backReferenceNames = [];
  this.branchID = null;
};
RegExpValidationState.prototype.reset = function reset(start, pattern, flags) {
  var unicodeSets = flags.indexOf("v") !== -1;
  var unicode = flags.indexOf("u") !== -1;
  this.start = start | 0;
  this.source = pattern + "";
  this.flags = flags;
  if (unicodeSets && this.parser.options.ecmaVersion >= 15) {
    this.switchU = true;
    this.switchV = true;
    this.switchN = true;
  } else {
    this.switchU = unicode && this.parser.options.ecmaVersion >= 6;
    this.switchV = false;
    this.switchN = unicode && this.parser.options.ecmaVersion >= 9;
  }
};
RegExpValidationState.prototype.raise = function raise(message) {
  this.parser.raiseRecoverable(this.start, "Invalid regular expression: /" + this.source + "/: " + message);
};
RegExpValidationState.prototype.at = function at(i2, forceU) {
  if (forceU === void 0) forceU = false;
  var s = this.source;
  var l = s.length;
  if (i2 >= l) {
    return -1;
  }
  var c = s.charCodeAt(i2);
  if (!(forceU || this.switchU) || c <= 55295 || c >= 57344 || i2 + 1 >= l) {
    return c;
  }
  var next = s.charCodeAt(i2 + 1);
  return next >= 56320 && next <= 57343 ? (c << 10) + next - 56613888 : c;
};
RegExpValidationState.prototype.nextIndex = function nextIndex(i2, forceU) {
  if (forceU === void 0) forceU = false;
  var s = this.source;
  var l = s.length;
  if (i2 >= l) {
    return l;
  }
  var c = s.charCodeAt(i2), next;
  if (!(forceU || this.switchU) || c <= 55295 || c >= 57344 || i2 + 1 >= l || (next = s.charCodeAt(i2 + 1)) < 56320 || next > 57343) {
    return i2 + 1;
  }
  return i2 + 2;
};
RegExpValidationState.prototype.current = function current(forceU) {
  if (forceU === void 0) forceU = false;
  return this.at(this.pos, forceU);
};
RegExpValidationState.prototype.lookahead = function lookahead(forceU) {
  if (forceU === void 0) forceU = false;
  return this.at(this.nextIndex(this.pos, forceU), forceU);
};
RegExpValidationState.prototype.advance = function advance(forceU) {
  if (forceU === void 0) forceU = false;
  this.pos = this.nextIndex(this.pos, forceU);
};
RegExpValidationState.prototype.eat = function eat(ch, forceU) {
  if (forceU === void 0) forceU = false;
  if (this.current(forceU) === ch) {
    this.advance(forceU);
    return true;
  }
  return false;
};
RegExpValidationState.prototype.eatChars = function eatChars(chs, forceU) {
  if (forceU === void 0) forceU = false;
  var pos = this.pos;
  for (var i2 = 0, list3 = chs; i2 < list3.length; i2 += 1) {
    var ch = list3[i2];
    var current2 = this.at(pos, forceU);
    if (current2 === -1 || current2 !== ch) {
      return false;
    }
    pos = this.nextIndex(pos, forceU);
  }
  this.pos = pos;
  return true;
};
pp$1.validateRegExpFlags = function(state) {
  var validFlags = state.validFlags;
  var flags = state.flags;
  var u = false;
  var v = false;
  for (var i2 = 0; i2 < flags.length; i2++) {
    var flag = flags.charAt(i2);
    if (validFlags.indexOf(flag) === -1) {
      this.raise(state.start, "Invalid regular expression flag");
    }
    if (flags.indexOf(flag, i2 + 1) > -1) {
      this.raise(state.start, "Duplicate regular expression flag");
    }
    if (flag === "u") {
      u = true;
    }
    if (flag === "v") {
      v = true;
    }
  }
  if (this.options.ecmaVersion >= 15 && u && v) {
    this.raise(state.start, "Invalid regular expression flag");
  }
};
function hasProp(obj) {
  for (var _ in obj) {
    return true;
  }
  return false;
}
pp$1.validateRegExpPattern = function(state) {
  this.regexp_pattern(state);
  if (!state.switchN && this.options.ecmaVersion >= 9 && hasProp(state.groupNames)) {
    state.switchN = true;
    this.regexp_pattern(state);
  }
};
pp$1.regexp_pattern = function(state) {
  state.pos = 0;
  state.lastIntValue = 0;
  state.lastStringValue = "";
  state.lastAssertionIsQuantifiable = false;
  state.numCapturingParens = 0;
  state.maxBackReference = 0;
  state.groupNames = /* @__PURE__ */ Object.create(null);
  state.backReferenceNames.length = 0;
  state.branchID = null;
  this.regexp_disjunction(state);
  if (state.pos !== state.source.length) {
    if (state.eat(
      41
      /* ) */
    )) {
      state.raise("Unmatched ')'");
    }
    if (state.eat(
      93
      /* ] */
    ) || state.eat(
      125
      /* } */
    )) {
      state.raise("Lone quantifier brackets");
    }
  }
  if (state.maxBackReference > state.numCapturingParens) {
    state.raise("Invalid escape");
  }
  for (var i2 = 0, list3 = state.backReferenceNames; i2 < list3.length; i2 += 1) {
    var name = list3[i2];
    if (!state.groupNames[name]) {
      state.raise("Invalid named capture referenced");
    }
  }
};
pp$1.regexp_disjunction = function(state) {
  var trackDisjunction = this.options.ecmaVersion >= 16;
  if (trackDisjunction) {
    state.branchID = new BranchID(state.branchID, null);
  }
  this.regexp_alternative(state);
  while (state.eat(
    124
    /* | */
  )) {
    if (trackDisjunction) {
      state.branchID = state.branchID.sibling();
    }
    this.regexp_alternative(state);
  }
  if (trackDisjunction) {
    state.branchID = state.branchID.parent;
  }
  if (this.regexp_eatQuantifier(state, true)) {
    state.raise("Nothing to repeat");
  }
  if (state.eat(
    123
    /* { */
  )) {
    state.raise("Lone quantifier brackets");
  }
};
pp$1.regexp_alternative = function(state) {
  while (state.pos < state.source.length && this.regexp_eatTerm(state)) {
  }
};
pp$1.regexp_eatTerm = function(state) {
  if (this.regexp_eatAssertion(state)) {
    if (state.lastAssertionIsQuantifiable && this.regexp_eatQuantifier(state)) {
      if (state.switchU) {
        state.raise("Invalid quantifier");
      }
    }
    return true;
  }
  if (state.switchU ? this.regexp_eatAtom(state) : this.regexp_eatExtendedAtom(state)) {
    this.regexp_eatQuantifier(state);
    return true;
  }
  return false;
};
pp$1.regexp_eatAssertion = function(state) {
  var start = state.pos;
  state.lastAssertionIsQuantifiable = false;
  if (state.eat(
    94
    /* ^ */
  ) || state.eat(
    36
    /* $ */
  )) {
    return true;
  }
  if (state.eat(
    92
    /* \ */
  )) {
    if (state.eat(
      66
      /* B */
    ) || state.eat(
      98
      /* b */
    )) {
      return true;
    }
    state.pos = start;
  }
  if (state.eat(
    40
    /* ( */
  ) && state.eat(
    63
    /* ? */
  )) {
    var lookbehind = false;
    if (this.options.ecmaVersion >= 9) {
      lookbehind = state.eat(
        60
        /* < */
      );
    }
    if (state.eat(
      61
      /* = */
    ) || state.eat(
      33
      /* ! */
    )) {
      this.regexp_disjunction(state);
      if (!state.eat(
        41
        /* ) */
      )) {
        state.raise("Unterminated group");
      }
      state.lastAssertionIsQuantifiable = !lookbehind;
      return true;
    }
  }
  state.pos = start;
  return false;
};
pp$1.regexp_eatQuantifier = function(state, noError) {
  if (noError === void 0) noError = false;
  if (this.regexp_eatQuantifierPrefix(state, noError)) {
    state.eat(
      63
      /* ? */
    );
    return true;
  }
  return false;
};
pp$1.regexp_eatQuantifierPrefix = function(state, noError) {
  return state.eat(
    42
    /* * */
  ) || state.eat(
    43
    /* + */
  ) || state.eat(
    63
    /* ? */
  ) || this.regexp_eatBracedQuantifier(state, noError);
};
pp$1.regexp_eatBracedQuantifier = function(state, noError) {
  var start = state.pos;
  if (state.eat(
    123
    /* { */
  )) {
    var min = 0, max = -1;
    if (this.regexp_eatDecimalDigits(state)) {
      min = state.lastIntValue;
      if (state.eat(
        44
        /* , */
      ) && this.regexp_eatDecimalDigits(state)) {
        max = state.lastIntValue;
      }
      if (state.eat(
        125
        /* } */
      )) {
        if (max !== -1 && max < min && !noError) {
          state.raise("numbers out of order in {} quantifier");
        }
        return true;
      }
    }
    if (state.switchU && !noError) {
      state.raise("Incomplete quantifier");
    }
    state.pos = start;
  }
  return false;
};
pp$1.regexp_eatAtom = function(state) {
  return this.regexp_eatPatternCharacters(state) || state.eat(
    46
    /* . */
  ) || this.regexp_eatReverseSolidusAtomEscape(state) || this.regexp_eatCharacterClass(state) || this.regexp_eatUncapturingGroup(state) || this.regexp_eatCapturingGroup(state);
};
pp$1.regexp_eatReverseSolidusAtomEscape = function(state) {
  var start = state.pos;
  if (state.eat(
    92
    /* \ */
  )) {
    if (this.regexp_eatAtomEscape(state)) {
      return true;
    }
    state.pos = start;
  }
  return false;
};
pp$1.regexp_eatUncapturingGroup = function(state) {
  var start = state.pos;
  if (state.eat(
    40
    /* ( */
  )) {
    if (state.eat(
      63
      /* ? */
    )) {
      if (this.options.ecmaVersion >= 16) {
        var addModifiers = this.regexp_eatModifiers(state);
        var hasHyphen = state.eat(
          45
          /* - */
        );
        if (addModifiers || hasHyphen) {
          for (var i2 = 0; i2 < addModifiers.length; i2++) {
            var modifier = addModifiers.charAt(i2);
            if (addModifiers.indexOf(modifier, i2 + 1) > -1) {
              state.raise("Duplicate regular expression modifiers");
            }
          }
          if (hasHyphen) {
            var removeModifiers = this.regexp_eatModifiers(state);
            if (!addModifiers && !removeModifiers && state.current() === 58) {
              state.raise("Invalid regular expression modifiers");
            }
            for (var i$1 = 0; i$1 < removeModifiers.length; i$1++) {
              var modifier$1 = removeModifiers.charAt(i$1);
              if (removeModifiers.indexOf(modifier$1, i$1 + 1) > -1 || addModifiers.indexOf(modifier$1) > -1) {
                state.raise("Duplicate regular expression modifiers");
              }
            }
          }
        }
      }
      if (state.eat(
        58
        /* : */
      )) {
        this.regexp_disjunction(state);
        if (state.eat(
          41
          /* ) */
        )) {
          return true;
        }
        state.raise("Unterminated group");
      }
    }
    state.pos = start;
  }
  return false;
};
pp$1.regexp_eatCapturingGroup = function(state) {
  if (state.eat(
    40
    /* ( */
  )) {
    if (this.options.ecmaVersion >= 9) {
      this.regexp_groupSpecifier(state);
    } else if (state.current() === 63) {
      state.raise("Invalid group");
    }
    this.regexp_disjunction(state);
    if (state.eat(
      41
      /* ) */
    )) {
      state.numCapturingParens += 1;
      return true;
    }
    state.raise("Unterminated group");
  }
  return false;
};
pp$1.regexp_eatModifiers = function(state) {
  var modifiers = "";
  var ch = 0;
  while ((ch = state.current()) !== -1 && isRegularExpressionModifier(ch)) {
    modifiers += codePointToString(ch);
    state.advance();
  }
  return modifiers;
};
function isRegularExpressionModifier(ch) {
  return ch === 105 || ch === 109 || ch === 115;
}
pp$1.regexp_eatExtendedAtom = function(state) {
  return state.eat(
    46
    /* . */
  ) || this.regexp_eatReverseSolidusAtomEscape(state) || this.regexp_eatCharacterClass(state) || this.regexp_eatUncapturingGroup(state) || this.regexp_eatCapturingGroup(state) || this.regexp_eatInvalidBracedQuantifier(state) || this.regexp_eatExtendedPatternCharacter(state);
};
pp$1.regexp_eatInvalidBracedQuantifier = function(state) {
  if (this.regexp_eatBracedQuantifier(state, true)) {
    state.raise("Nothing to repeat");
  }
  return false;
};
pp$1.regexp_eatSyntaxCharacter = function(state) {
  var ch = state.current();
  if (isSyntaxCharacter(ch)) {
    state.lastIntValue = ch;
    state.advance();
    return true;
  }
  return false;
};
function isSyntaxCharacter(ch) {
  return ch === 36 || ch >= 40 && ch <= 43 || ch === 46 || ch === 63 || ch >= 91 && ch <= 94 || ch >= 123 && ch <= 125;
}
pp$1.regexp_eatPatternCharacters = function(state) {
  var start = state.pos;
  var ch = 0;
  while ((ch = state.current()) !== -1 && !isSyntaxCharacter(ch)) {
    state.advance();
  }
  return state.pos !== start;
};
pp$1.regexp_eatExtendedPatternCharacter = function(state) {
  var ch = state.current();
  if (ch !== -1 && ch !== 36 && !(ch >= 40 && ch <= 43) && ch !== 46 && ch !== 63 && ch !== 91 && ch !== 94 && ch !== 124) {
    state.advance();
    return true;
  }
  return false;
};
pp$1.regexp_groupSpecifier = function(state) {
  if (state.eat(
    63
    /* ? */
  )) {
    if (!this.regexp_eatGroupName(state)) {
      state.raise("Invalid group");
    }
    var trackDisjunction = this.options.ecmaVersion >= 16;
    var known = state.groupNames[state.lastStringValue];
    if (known) {
      if (trackDisjunction) {
        for (var i2 = 0, list3 = known; i2 < list3.length; i2 += 1) {
          var altID = list3[i2];
          if (!altID.separatedFrom(state.branchID)) {
            state.raise("Duplicate capture group name");
          }
        }
      } else {
        state.raise("Duplicate capture group name");
      }
    }
    if (trackDisjunction) {
      (known || (state.groupNames[state.lastStringValue] = [])).push(state.branchID);
    } else {
      state.groupNames[state.lastStringValue] = true;
    }
  }
};
pp$1.regexp_eatGroupName = function(state) {
  state.lastStringValue = "";
  if (state.eat(
    60
    /* < */
  )) {
    if (this.regexp_eatRegExpIdentifierName(state) && state.eat(
      62
      /* > */
    )) {
      return true;
    }
    state.raise("Invalid capture group name");
  }
  return false;
};
pp$1.regexp_eatRegExpIdentifierName = function(state) {
  state.lastStringValue = "";
  if (this.regexp_eatRegExpIdentifierStart(state)) {
    state.lastStringValue += codePointToString(state.lastIntValue);
    while (this.regexp_eatRegExpIdentifierPart(state)) {
      state.lastStringValue += codePointToString(state.lastIntValue);
    }
    return true;
  }
  return false;
};
pp$1.regexp_eatRegExpIdentifierStart = function(state) {
  var start = state.pos;
  var forceU = this.options.ecmaVersion >= 11;
  var ch = state.current(forceU);
  state.advance(forceU);
  if (ch === 92 && this.regexp_eatRegExpUnicodeEscapeSequence(state, forceU)) {
    ch = state.lastIntValue;
  }
  if (isRegExpIdentifierStart(ch)) {
    state.lastIntValue = ch;
    return true;
  }
  state.pos = start;
  return false;
};
function isRegExpIdentifierStart(ch) {
  return isIdentifierStart(ch, true) || ch === 36 || ch === 95;
}
pp$1.regexp_eatRegExpIdentifierPart = function(state) {
  var start = state.pos;
  var forceU = this.options.ecmaVersion >= 11;
  var ch = state.current(forceU);
  state.advance(forceU);
  if (ch === 92 && this.regexp_eatRegExpUnicodeEscapeSequence(state, forceU)) {
    ch = state.lastIntValue;
  }
  if (isRegExpIdentifierPart(ch)) {
    state.lastIntValue = ch;
    return true;
  }
  state.pos = start;
  return false;
};
function isRegExpIdentifierPart(ch) {
  return isIdentifierChar(ch, true) || ch === 36 || ch === 95 || ch === 8204 || ch === 8205;
}
pp$1.regexp_eatAtomEscape = function(state) {
  if (this.regexp_eatBackReference(state) || this.regexp_eatCharacterClassEscape(state) || this.regexp_eatCharacterEscape(state) || state.switchN && this.regexp_eatKGroupName(state)) {
    return true;
  }
  if (state.switchU) {
    if (state.current() === 99) {
      state.raise("Invalid unicode escape");
    }
    state.raise("Invalid escape");
  }
  return false;
};
pp$1.regexp_eatBackReference = function(state) {
  var start = state.pos;
  if (this.regexp_eatDecimalEscape(state)) {
    var n = state.lastIntValue;
    if (state.switchU) {
      if (n > state.maxBackReference) {
        state.maxBackReference = n;
      }
      return true;
    }
    if (n <= state.numCapturingParens) {
      return true;
    }
    state.pos = start;
  }
  return false;
};
pp$1.regexp_eatKGroupName = function(state) {
  if (state.eat(
    107
    /* k */
  )) {
    if (this.regexp_eatGroupName(state)) {
      state.backReferenceNames.push(state.lastStringValue);
      return true;
    }
    state.raise("Invalid named reference");
  }
  return false;
};
pp$1.regexp_eatCharacterEscape = function(state) {
  return this.regexp_eatControlEscape(state) || this.regexp_eatCControlLetter(state) || this.regexp_eatZero(state) || this.regexp_eatHexEscapeSequence(state) || this.regexp_eatRegExpUnicodeEscapeSequence(state, false) || !state.switchU && this.regexp_eatLegacyOctalEscapeSequence(state) || this.regexp_eatIdentityEscape(state);
};
pp$1.regexp_eatCControlLetter = function(state) {
  var start = state.pos;
  if (state.eat(
    99
    /* c */
  )) {
    if (this.regexp_eatControlLetter(state)) {
      return true;
    }
    state.pos = start;
  }
  return false;
};
pp$1.regexp_eatZero = function(state) {
  if (state.current() === 48 && !isDecimalDigit(state.lookahead())) {
    state.lastIntValue = 0;
    state.advance();
    return true;
  }
  return false;
};
pp$1.regexp_eatControlEscape = function(state) {
  var ch = state.current();
  if (ch === 116) {
    state.lastIntValue = 9;
    state.advance();
    return true;
  }
  if (ch === 110) {
    state.lastIntValue = 10;
    state.advance();
    return true;
  }
  if (ch === 118) {
    state.lastIntValue = 11;
    state.advance();
    return true;
  }
  if (ch === 102) {
    state.lastIntValue = 12;
    state.advance();
    return true;
  }
  if (ch === 114) {
    state.lastIntValue = 13;
    state.advance();
    return true;
  }
  return false;
};
pp$1.regexp_eatControlLetter = function(state) {
  var ch = state.current();
  if (isControlLetter(ch)) {
    state.lastIntValue = ch % 32;
    state.advance();
    return true;
  }
  return false;
};
function isControlLetter(ch) {
  return ch >= 65 && ch <= 90 || ch >= 97 && ch <= 122;
}
pp$1.regexp_eatRegExpUnicodeEscapeSequence = function(state, forceU) {
  if (forceU === void 0) forceU = false;
  var start = state.pos;
  var switchU = forceU || state.switchU;
  if (state.eat(
    117
    /* u */
  )) {
    if (this.regexp_eatFixedHexDigits(state, 4)) {
      var lead = state.lastIntValue;
      if (switchU && lead >= 55296 && lead <= 56319) {
        var leadSurrogateEnd = state.pos;
        if (state.eat(
          92
          /* \ */
        ) && state.eat(
          117
          /* u */
        ) && this.regexp_eatFixedHexDigits(state, 4)) {
          var trail = state.lastIntValue;
          if (trail >= 56320 && trail <= 57343) {
            state.lastIntValue = (lead - 55296) * 1024 + (trail - 56320) + 65536;
            return true;
          }
        }
        state.pos = leadSurrogateEnd;
        state.lastIntValue = lead;
      }
      return true;
    }
    if (switchU && state.eat(
      123
      /* { */
    ) && this.regexp_eatHexDigits(state) && state.eat(
      125
      /* } */
    ) && isValidUnicode(state.lastIntValue)) {
      return true;
    }
    if (switchU) {
      state.raise("Invalid unicode escape");
    }
    state.pos = start;
  }
  return false;
};
function isValidUnicode(ch) {
  return ch >= 0 && ch <= 1114111;
}
pp$1.regexp_eatIdentityEscape = function(state) {
  if (state.switchU) {
    if (this.regexp_eatSyntaxCharacter(state)) {
      return true;
    }
    if (state.eat(
      47
      /* / */
    )) {
      state.lastIntValue = 47;
      return true;
    }
    return false;
  }
  var ch = state.current();
  if (ch !== 99 && (!state.switchN || ch !== 107)) {
    state.lastIntValue = ch;
    state.advance();
    return true;
  }
  return false;
};
pp$1.regexp_eatDecimalEscape = function(state) {
  state.lastIntValue = 0;
  var ch = state.current();
  if (ch >= 49 && ch <= 57) {
    do {
      state.lastIntValue = 10 * state.lastIntValue + (ch - 48);
      state.advance();
    } while ((ch = state.current()) >= 48 && ch <= 57);
    return true;
  }
  return false;
};
var CharSetNone = 0;
var CharSetOk = 1;
var CharSetString = 2;
pp$1.regexp_eatCharacterClassEscape = function(state) {
  var ch = state.current();
  if (isCharacterClassEscape(ch)) {
    state.lastIntValue = -1;
    state.advance();
    return CharSetOk;
  }
  var negate = false;
  if (state.switchU && this.options.ecmaVersion >= 9 && ((negate = ch === 80) || ch === 112)) {
    state.lastIntValue = -1;
    state.advance();
    var result;
    if (state.eat(
      123
      /* { */
    ) && (result = this.regexp_eatUnicodePropertyValueExpression(state)) && state.eat(
      125
      /* } */
    )) {
      if (negate && result === CharSetString) {
        state.raise("Invalid property name");
      }
      return result;
    }
    state.raise("Invalid property name");
  }
  return CharSetNone;
};
function isCharacterClassEscape(ch) {
  return ch === 100 || ch === 68 || ch === 115 || ch === 83 || ch === 119 || ch === 87;
}
pp$1.regexp_eatUnicodePropertyValueExpression = function(state) {
  var start = state.pos;
  if (this.regexp_eatUnicodePropertyName(state) && state.eat(
    61
    /* = */
  )) {
    var name = state.lastStringValue;
    if (this.regexp_eatUnicodePropertyValue(state)) {
      var value = state.lastStringValue;
      this.regexp_validateUnicodePropertyNameAndValue(state, name, value);
      return CharSetOk;
    }
  }
  state.pos = start;
  if (this.regexp_eatLoneUnicodePropertyNameOrValue(state)) {
    var nameOrValue = state.lastStringValue;
    return this.regexp_validateUnicodePropertyNameOrValue(state, nameOrValue);
  }
  return CharSetNone;
};
pp$1.regexp_validateUnicodePropertyNameAndValue = function(state, name, value) {
  if (!hasOwn(state.unicodeProperties.nonBinary, name)) {
    state.raise("Invalid property name");
  }
  if (!state.unicodeProperties.nonBinary[name].test(value)) {
    state.raise("Invalid property value");
  }
};
pp$1.regexp_validateUnicodePropertyNameOrValue = function(state, nameOrValue) {
  if (state.unicodeProperties.binary.test(nameOrValue)) {
    return CharSetOk;
  }
  if (state.switchV && state.unicodeProperties.binaryOfStrings.test(nameOrValue)) {
    return CharSetString;
  }
  state.raise("Invalid property name");
};
pp$1.regexp_eatUnicodePropertyName = function(state) {
  var ch = 0;
  state.lastStringValue = "";
  while (isUnicodePropertyNameCharacter(ch = state.current())) {
    state.lastStringValue += codePointToString(ch);
    state.advance();
  }
  return state.lastStringValue !== "";
};
function isUnicodePropertyNameCharacter(ch) {
  return isControlLetter(ch) || ch === 95;
}
pp$1.regexp_eatUnicodePropertyValue = function(state) {
  var ch = 0;
  state.lastStringValue = "";
  while (isUnicodePropertyValueCharacter(ch = state.current())) {
    state.lastStringValue += codePointToString(ch);
    state.advance();
  }
  return state.lastStringValue !== "";
};
function isUnicodePropertyValueCharacter(ch) {
  return isUnicodePropertyNameCharacter(ch) || isDecimalDigit(ch);
}
pp$1.regexp_eatLoneUnicodePropertyNameOrValue = function(state) {
  return this.regexp_eatUnicodePropertyValue(state);
};
pp$1.regexp_eatCharacterClass = function(state) {
  if (state.eat(
    91
    /* [ */
  )) {
    var negate = state.eat(
      94
      /* ^ */
    );
    var result = this.regexp_classContents(state);
    if (!state.eat(
      93
      /* ] */
    )) {
      state.raise("Unterminated character class");
    }
    if (negate && result === CharSetString) {
      state.raise("Negated character class may contain strings");
    }
    return true;
  }
  return false;
};
pp$1.regexp_classContents = function(state) {
  if (state.current() === 93) {
    return CharSetOk;
  }
  if (state.switchV) {
    return this.regexp_classSetExpression(state);
  }
  this.regexp_nonEmptyClassRanges(state);
  return CharSetOk;
};
pp$1.regexp_nonEmptyClassRanges = function(state) {
  while (this.regexp_eatClassAtom(state)) {
    var left = state.lastIntValue;
    if (state.eat(
      45
      /* - */
    ) && this.regexp_eatClassAtom(state)) {
      var right = state.lastIntValue;
      if (state.switchU && (left === -1 || right === -1)) {
        state.raise("Invalid character class");
      }
      if (left !== -1 && right !== -1 && left > right) {
        state.raise("Range out of order in character class");
      }
    }
  }
};
pp$1.regexp_eatClassAtom = function(state) {
  var start = state.pos;
  if (state.eat(
    92
    /* \ */
  )) {
    if (this.regexp_eatClassEscape(state)) {
      return true;
    }
    if (state.switchU) {
      var ch$1 = state.current();
      if (ch$1 === 99 || isOctalDigit(ch$1)) {
        state.raise("Invalid class escape");
      }
      state.raise("Invalid escape");
    }
    state.pos = start;
  }
  var ch = state.current();
  if (ch !== 93) {
    state.lastIntValue = ch;
    state.advance();
    return true;
  }
  return false;
};
pp$1.regexp_eatClassEscape = function(state) {
  var start = state.pos;
  if (state.eat(
    98
    /* b */
  )) {
    state.lastIntValue = 8;
    return true;
  }
  if (state.switchU && state.eat(
    45
    /* - */
  )) {
    state.lastIntValue = 45;
    return true;
  }
  if (!state.switchU && state.eat(
    99
    /* c */
  )) {
    if (this.regexp_eatClassControlLetter(state)) {
      return true;
    }
    state.pos = start;
  }
  return this.regexp_eatCharacterClassEscape(state) || this.regexp_eatCharacterEscape(state);
};
pp$1.regexp_classSetExpression = function(state) {
  var result = CharSetOk, subResult;
  if (this.regexp_eatClassSetRange(state)) ;
  else if (subResult = this.regexp_eatClassSetOperand(state)) {
    if (subResult === CharSetString) {
      result = CharSetString;
    }
    var start = state.pos;
    while (state.eatChars(
      [38, 38]
      /* && */
    )) {
      if (state.current() !== 38 && (subResult = this.regexp_eatClassSetOperand(state))) {
        if (subResult !== CharSetString) {
          result = CharSetOk;
        }
        continue;
      }
      state.raise("Invalid character in character class");
    }
    if (start !== state.pos) {
      return result;
    }
    while (state.eatChars(
      [45, 45]
      /* -- */
    )) {
      if (this.regexp_eatClassSetOperand(state)) {
        continue;
      }
      state.raise("Invalid character in character class");
    }
    if (start !== state.pos) {
      return result;
    }
  } else {
    state.raise("Invalid character in character class");
  }
  for (; ; ) {
    if (this.regexp_eatClassSetRange(state)) {
      continue;
    }
    subResult = this.regexp_eatClassSetOperand(state);
    if (!subResult) {
      return result;
    }
    if (subResult === CharSetString) {
      result = CharSetString;
    }
  }
};
pp$1.regexp_eatClassSetRange = function(state) {
  var start = state.pos;
  if (this.regexp_eatClassSetCharacter(state)) {
    var left = state.lastIntValue;
    if (state.eat(
      45
      /* - */
    ) && this.regexp_eatClassSetCharacter(state)) {
      var right = state.lastIntValue;
      if (left !== -1 && right !== -1 && left > right) {
        state.raise("Range out of order in character class");
      }
      return true;
    }
    state.pos = start;
  }
  return false;
};
pp$1.regexp_eatClassSetOperand = function(state) {
  if (this.regexp_eatClassSetCharacter(state)) {
    return CharSetOk;
  }
  return this.regexp_eatClassStringDisjunction(state) || this.regexp_eatNestedClass(state);
};
pp$1.regexp_eatNestedClass = function(state) {
  var start = state.pos;
  if (state.eat(
    91
    /* [ */
  )) {
    var negate = state.eat(
      94
      /* ^ */
    );
    var result = this.regexp_classContents(state);
    if (state.eat(
      93
      /* ] */
    )) {
      if (negate && result === CharSetString) {
        state.raise("Negated character class may contain strings");
      }
      return result;
    }
    state.pos = start;
  }
  if (state.eat(
    92
    /* \ */
  )) {
    var result$1 = this.regexp_eatCharacterClassEscape(state);
    if (result$1) {
      return result$1;
    }
    state.pos = start;
  }
  return null;
};
pp$1.regexp_eatClassStringDisjunction = function(state) {
  var start = state.pos;
  if (state.eatChars(
    [92, 113]
    /* \q */
  )) {
    if (state.eat(
      123
      /* { */
    )) {
      var result = this.regexp_classStringDisjunctionContents(state);
      if (state.eat(
        125
        /* } */
      )) {
        return result;
      }
    } else {
      state.raise("Invalid escape");
    }
    state.pos = start;
  }
  return null;
};
pp$1.regexp_classStringDisjunctionContents = function(state) {
  var result = this.regexp_classString(state);
  while (state.eat(
    124
    /* | */
  )) {
    if (this.regexp_classString(state) === CharSetString) {
      result = CharSetString;
    }
  }
  return result;
};
pp$1.regexp_classString = function(state) {
  var count = 0;
  while (this.regexp_eatClassSetCharacter(state)) {
    count++;
  }
  return count === 1 ? CharSetOk : CharSetString;
};
pp$1.regexp_eatClassSetCharacter = function(state) {
  var start = state.pos;
  if (state.eat(
    92
    /* \ */
  )) {
    if (this.regexp_eatCharacterEscape(state) || this.regexp_eatClassSetReservedPunctuator(state)) {
      return true;
    }
    if (state.eat(
      98
      /* b */
    )) {
      state.lastIntValue = 8;
      return true;
    }
    state.pos = start;
    return false;
  }
  var ch = state.current();
  if (ch < 0 || ch === state.lookahead() && isClassSetReservedDoublePunctuatorCharacter(ch)) {
    return false;
  }
  if (isClassSetSyntaxCharacter(ch)) {
    return false;
  }
  state.advance();
  state.lastIntValue = ch;
  return true;
};
function isClassSetReservedDoublePunctuatorCharacter(ch) {
  return ch === 33 || ch >= 35 && ch <= 38 || ch >= 42 && ch <= 44 || ch === 46 || ch >= 58 && ch <= 64 || ch === 94 || ch === 96 || ch === 126;
}
function isClassSetSyntaxCharacter(ch) {
  return ch === 40 || ch === 41 || ch === 45 || ch === 47 || ch >= 91 && ch <= 93 || ch >= 123 && ch <= 125;
}
pp$1.regexp_eatClassSetReservedPunctuator = function(state) {
  var ch = state.current();
  if (isClassSetReservedPunctuator(ch)) {
    state.lastIntValue = ch;
    state.advance();
    return true;
  }
  return false;
};
function isClassSetReservedPunctuator(ch) {
  return ch === 33 || ch === 35 || ch === 37 || ch === 38 || ch === 44 || ch === 45 || ch >= 58 && ch <= 62 || ch === 64 || ch === 96 || ch === 126;
}
pp$1.regexp_eatClassControlLetter = function(state) {
  var ch = state.current();
  if (isDecimalDigit(ch) || ch === 95) {
    state.lastIntValue = ch % 32;
    state.advance();
    return true;
  }
  return false;
};
pp$1.regexp_eatHexEscapeSequence = function(state) {
  var start = state.pos;
  if (state.eat(
    120
    /* x */
  )) {
    if (this.regexp_eatFixedHexDigits(state, 2)) {
      return true;
    }
    if (state.switchU) {
      state.raise("Invalid escape");
    }
    state.pos = start;
  }
  return false;
};
pp$1.regexp_eatDecimalDigits = function(state) {
  var start = state.pos;
  var ch = 0;
  state.lastIntValue = 0;
  while (isDecimalDigit(ch = state.current())) {
    state.lastIntValue = 10 * state.lastIntValue + (ch - 48);
    state.advance();
  }
  return state.pos !== start;
};
function isDecimalDigit(ch) {
  return ch >= 48 && ch <= 57;
}
pp$1.regexp_eatHexDigits = function(state) {
  var start = state.pos;
  var ch = 0;
  state.lastIntValue = 0;
  while (isHexDigit(ch = state.current())) {
    state.lastIntValue = 16 * state.lastIntValue + hexToInt(ch);
    state.advance();
  }
  return state.pos !== start;
};
function isHexDigit(ch) {
  return ch >= 48 && ch <= 57 || ch >= 65 && ch <= 70 || ch >= 97 && ch <= 102;
}
function hexToInt(ch) {
  if (ch >= 65 && ch <= 70) {
    return 10 + (ch - 65);
  }
  if (ch >= 97 && ch <= 102) {
    return 10 + (ch - 97);
  }
  return ch - 48;
}
pp$1.regexp_eatLegacyOctalEscapeSequence = function(state) {
  if (this.regexp_eatOctalDigit(state)) {
    var n1 = state.lastIntValue;
    if (this.regexp_eatOctalDigit(state)) {
      var n2 = state.lastIntValue;
      if (n1 <= 3 && this.regexp_eatOctalDigit(state)) {
        state.lastIntValue = n1 * 64 + n2 * 8 + state.lastIntValue;
      } else {
        state.lastIntValue = n1 * 8 + n2;
      }
    } else {
      state.lastIntValue = n1;
    }
    return true;
  }
  return false;
};
pp$1.regexp_eatOctalDigit = function(state) {
  var ch = state.current();
  if (isOctalDigit(ch)) {
    state.lastIntValue = ch - 48;
    state.advance();
    return true;
  }
  state.lastIntValue = 0;
  return false;
};
function isOctalDigit(ch) {
  return ch >= 48 && ch <= 55;
}
pp$1.regexp_eatFixedHexDigits = function(state, length) {
  var start = state.pos;
  state.lastIntValue = 0;
  for (var i2 = 0; i2 < length; ++i2) {
    var ch = state.current();
    if (!isHexDigit(ch)) {
      state.pos = start;
      return false;
    }
    state.lastIntValue = 16 * state.lastIntValue + hexToInt(ch);
    state.advance();
  }
  return true;
};
var Token = function Token2(p) {
  this.type = p.type;
  this.value = p.value;
  this.start = p.start;
  this.end = p.end;
  if (p.options.locations) {
    this.loc = new SourceLocation(p, p.startLoc, p.endLoc);
  }
  if (p.options.ranges) {
    this.range = [p.start, p.end];
  }
};
var pp = Parser.prototype;
pp.next = function(ignoreEscapeSequenceInKeyword) {
  if (!ignoreEscapeSequenceInKeyword && this.type.keyword && this.containsEsc) {
    this.raiseRecoverable(this.start, "Escape sequence in keyword " + this.type.keyword);
  }
  if (this.options.onToken) {
    this.options.onToken(new Token(this));
  }
  this.lastTokEnd = this.end;
  this.lastTokStart = this.start;
  this.lastTokEndLoc = this.endLoc;
  this.lastTokStartLoc = this.startLoc;
  this.nextToken();
};
pp.getToken = function() {
  this.next();
  return new Token(this);
};
if (typeof Symbol !== "undefined") {
  pp[Symbol.iterator] = function() {
    var this$1$1 = this;
    return {
      next: function() {
        var token = this$1$1.getToken();
        return {
          done: token.type === types$1.eof,
          value: token
        };
      }
    };
  };
}
pp.nextToken = function() {
  var curContext = this.curContext();
  if (!curContext || !curContext.preserveSpace) {
    this.skipSpace();
  }
  this.start = this.pos;
  if (this.options.locations) {
    this.startLoc = this.curPosition();
  }
  if (this.pos >= this.input.length) {
    return this.finishToken(types$1.eof);
  }
  if (curContext.override) {
    return curContext.override(this);
  } else {
    this.readToken(this.fullCharCodeAtPos());
  }
};
pp.readToken = function(code) {
  if (isIdentifierStart(code, this.options.ecmaVersion >= 6) || code === 92) {
    return this.readWord();
  }
  return this.getTokenFromCode(code);
};
pp.fullCharCodeAtPos = function() {
  var code = this.input.charCodeAt(this.pos);
  if (code <= 55295 || code >= 56320) {
    return code;
  }
  var next = this.input.charCodeAt(this.pos + 1);
  return next <= 56319 || next >= 57344 ? code : (code << 10) + next - 56613888;
};
pp.skipBlockComment = function() {
  var startLoc = this.options.onComment && this.curPosition();
  var start = this.pos, end = this.input.indexOf("*/", this.pos += 2);
  if (end === -1) {
    this.raise(this.pos - 2, "Unterminated comment");
  }
  this.pos = end + 2;
  if (this.options.locations) {
    for (var nextBreak = void 0, pos = start; (nextBreak = nextLineBreak(this.input, pos, this.pos)) > -1; ) {
      ++this.curLine;
      pos = this.lineStart = nextBreak;
    }
  }
  if (this.options.onComment) {
    this.options.onComment(
      true,
      this.input.slice(start + 2, end),
      start,
      this.pos,
      startLoc,
      this.curPosition()
    );
  }
};
pp.skipLineComment = function(startSkip) {
  var start = this.pos;
  var startLoc = this.options.onComment && this.curPosition();
  var ch = this.input.charCodeAt(this.pos += startSkip);
  while (this.pos < this.input.length && !isNewLine(ch)) {
    ch = this.input.charCodeAt(++this.pos);
  }
  if (this.options.onComment) {
    this.options.onComment(
      false,
      this.input.slice(start + startSkip, this.pos),
      start,
      this.pos,
      startLoc,
      this.curPosition()
    );
  }
};
pp.skipSpace = function() {
  loop: while (this.pos < this.input.length) {
    var ch = this.input.charCodeAt(this.pos);
    switch (ch) {
      case 32:
      case 160:
        ++this.pos;
        break;
      case 13:
        if (this.input.charCodeAt(this.pos + 1) === 10) {
          ++this.pos;
        }
      case 10:
      case 8232:
      case 8233:
        ++this.pos;
        if (this.options.locations) {
          ++this.curLine;
          this.lineStart = this.pos;
        }
        break;
      case 47:
        switch (this.input.charCodeAt(this.pos + 1)) {
          case 42:
            this.skipBlockComment();
            break;
          case 47:
            this.skipLineComment(2);
            break;
          default:
            break loop;
        }
        break;
      default:
        if (ch > 8 && ch < 14 || ch >= 5760 && nonASCIIwhitespace.test(String.fromCharCode(ch))) {
          ++this.pos;
        } else {
          break loop;
        }
    }
  }
};
pp.finishToken = function(type, val) {
  this.end = this.pos;
  if (this.options.locations) {
    this.endLoc = this.curPosition();
  }
  var prevType = this.type;
  this.type = type;
  this.value = val;
  this.updateContext(prevType);
};
pp.readToken_dot = function() {
  var next = this.input.charCodeAt(this.pos + 1);
  if (next >= 48 && next <= 57) {
    return this.readNumber(true);
  }
  var next2 = this.input.charCodeAt(this.pos + 2);
  if (this.options.ecmaVersion >= 6 && next === 46 && next2 === 46) {
    this.pos += 3;
    return this.finishToken(types$1.ellipsis);
  } else {
    ++this.pos;
    return this.finishToken(types$1.dot);
  }
};
pp.readToken_slash = function() {
  var next = this.input.charCodeAt(this.pos + 1);
  if (this.exprAllowed) {
    ++this.pos;
    return this.readRegexp();
  }
  if (next === 61) {
    return this.finishOp(types$1.assign, 2);
  }
  return this.finishOp(types$1.slash, 1);
};
pp.readToken_mult_modulo_exp = function(code) {
  var next = this.input.charCodeAt(this.pos + 1);
  var size = 1;
  var tokentype = code === 42 ? types$1.star : types$1.modulo;
  if (this.options.ecmaVersion >= 7 && code === 42 && next === 42) {
    ++size;
    tokentype = types$1.starstar;
    next = this.input.charCodeAt(this.pos + 2);
  }
  if (next === 61) {
    return this.finishOp(types$1.assign, size + 1);
  }
  return this.finishOp(tokentype, size);
};
pp.readToken_pipe_amp = function(code) {
  var next = this.input.charCodeAt(this.pos + 1);
  if (next === code) {
    if (this.options.ecmaVersion >= 12) {
      var next2 = this.input.charCodeAt(this.pos + 2);
      if (next2 === 61) {
        return this.finishOp(types$1.assign, 3);
      }
    }
    return this.finishOp(code === 124 ? types$1.logicalOR : types$1.logicalAND, 2);
  }
  if (next === 61) {
    return this.finishOp(types$1.assign, 2);
  }
  return this.finishOp(code === 124 ? types$1.bitwiseOR : types$1.bitwiseAND, 1);
};
pp.readToken_caret = function() {
  var next = this.input.charCodeAt(this.pos + 1);
  if (next === 61) {
    return this.finishOp(types$1.assign, 2);
  }
  return this.finishOp(types$1.bitwiseXOR, 1);
};
pp.readToken_plus_min = function(code) {
  var next = this.input.charCodeAt(this.pos + 1);
  if (next === code) {
    if (next === 45 && !this.inModule && this.input.charCodeAt(this.pos + 2) === 62 && (this.lastTokEnd === 0 || lineBreak.test(this.input.slice(this.lastTokEnd, this.pos)))) {
      this.skipLineComment(3);
      this.skipSpace();
      return this.nextToken();
    }
    return this.finishOp(types$1.incDec, 2);
  }
  if (next === 61) {
    return this.finishOp(types$1.assign, 2);
  }
  return this.finishOp(types$1.plusMin, 1);
};
pp.readToken_lt_gt = function(code) {
  var next = this.input.charCodeAt(this.pos + 1);
  var size = 1;
  if (next === code) {
    size = code === 62 && this.input.charCodeAt(this.pos + 2) === 62 ? 3 : 2;
    if (this.input.charCodeAt(this.pos + size) === 61) {
      return this.finishOp(types$1.assign, size + 1);
    }
    return this.finishOp(types$1.bitShift, size);
  }
  if (next === 33 && code === 60 && !this.inModule && this.input.charCodeAt(this.pos + 2) === 45 && this.input.charCodeAt(this.pos + 3) === 45) {
    this.skipLineComment(4);
    this.skipSpace();
    return this.nextToken();
  }
  if (next === 61) {
    size = 2;
  }
  return this.finishOp(types$1.relational, size);
};
pp.readToken_eq_excl = function(code) {
  var next = this.input.charCodeAt(this.pos + 1);
  if (next === 61) {
    return this.finishOp(types$1.equality, this.input.charCodeAt(this.pos + 2) === 61 ? 3 : 2);
  }
  if (code === 61 && next === 62 && this.options.ecmaVersion >= 6) {
    this.pos += 2;
    return this.finishToken(types$1.arrow);
  }
  return this.finishOp(code === 61 ? types$1.eq : types$1.prefix, 1);
};
pp.readToken_question = function() {
  var ecmaVersion2 = this.options.ecmaVersion;
  if (ecmaVersion2 >= 11) {
    var next = this.input.charCodeAt(this.pos + 1);
    if (next === 46) {
      var next2 = this.input.charCodeAt(this.pos + 2);
      if (next2 < 48 || next2 > 57) {
        return this.finishOp(types$1.questionDot, 2);
      }
    }
    if (next === 63) {
      if (ecmaVersion2 >= 12) {
        var next2$1 = this.input.charCodeAt(this.pos + 2);
        if (next2$1 === 61) {
          return this.finishOp(types$1.assign, 3);
        }
      }
      return this.finishOp(types$1.coalesce, 2);
    }
  }
  return this.finishOp(types$1.question, 1);
};
pp.readToken_numberSign = function() {
  var ecmaVersion2 = this.options.ecmaVersion;
  var code = 35;
  if (ecmaVersion2 >= 13) {
    ++this.pos;
    code = this.fullCharCodeAtPos();
    if (isIdentifierStart(code, true) || code === 92) {
      return this.finishToken(types$1.privateId, this.readWord1());
    }
  }
  this.raise(this.pos, "Unexpected character '" + codePointToString(code) + "'");
};
pp.getTokenFromCode = function(code) {
  switch (code) {
    // The interpretation of a dot depends on whether it is followed
    // by a digit or another two dots.
    case 46:
      return this.readToken_dot();
    // Punctuation tokens.
    case 40:
      ++this.pos;
      return this.finishToken(types$1.parenL);
    case 41:
      ++this.pos;
      return this.finishToken(types$1.parenR);
    case 59:
      ++this.pos;
      return this.finishToken(types$1.semi);
    case 44:
      ++this.pos;
      return this.finishToken(types$1.comma);
    case 91:
      ++this.pos;
      return this.finishToken(types$1.bracketL);
    case 93:
      ++this.pos;
      return this.finishToken(types$1.bracketR);
    case 123:
      ++this.pos;
      return this.finishToken(types$1.braceL);
    case 125:
      ++this.pos;
      return this.finishToken(types$1.braceR);
    case 58:
      ++this.pos;
      return this.finishToken(types$1.colon);
    case 96:
      if (this.options.ecmaVersion < 6) {
        break;
      }
      ++this.pos;
      return this.finishToken(types$1.backQuote);
    case 48:
      var next = this.input.charCodeAt(this.pos + 1);
      if (next === 120 || next === 88) {
        return this.readRadixNumber(16);
      }
      if (this.options.ecmaVersion >= 6) {
        if (next === 111 || next === 79) {
          return this.readRadixNumber(8);
        }
        if (next === 98 || next === 66) {
          return this.readRadixNumber(2);
        }
      }
    // Anything else beginning with a digit is an integer, octal
    // number, or float.
    case 49:
    case 50:
    case 51:
    case 52:
    case 53:
    case 54:
    case 55:
    case 56:
    case 57:
      return this.readNumber(false);
    // Quotes produce strings.
    case 34:
    case 39:
      return this.readString(code);
    // Operators are parsed inline in tiny state machines. '=' (61) is
    // often referred to. `finishOp` simply skips the amount of
    // characters it is given as second argument, and returns a token
    // of the type given by its first argument.
    case 47:
      return this.readToken_slash();
    case 37:
    case 42:
      return this.readToken_mult_modulo_exp(code);
    case 124:
    case 38:
      return this.readToken_pipe_amp(code);
    case 94:
      return this.readToken_caret();
    case 43:
    case 45:
      return this.readToken_plus_min(code);
    case 60:
    case 62:
      return this.readToken_lt_gt(code);
    case 61:
    case 33:
      return this.readToken_eq_excl(code);
    case 63:
      return this.readToken_question();
    case 126:
      return this.finishOp(types$1.prefix, 1);
    case 35:
      return this.readToken_numberSign();
  }
  this.raise(this.pos, "Unexpected character '" + codePointToString(code) + "'");
};
pp.finishOp = function(type, size) {
  var str = this.input.slice(this.pos, this.pos + size);
  this.pos += size;
  return this.finishToken(type, str);
};
pp.readRegexp = function() {
  var escaped, inClass, start = this.pos;
  for (; ; ) {
    if (this.pos >= this.input.length) {
      this.raise(start, "Unterminated regular expression");
    }
    var ch = this.input.charAt(this.pos);
    if (lineBreak.test(ch)) {
      this.raise(start, "Unterminated regular expression");
    }
    if (!escaped) {
      if (ch === "[") {
        inClass = true;
      } else if (ch === "]" && inClass) {
        inClass = false;
      } else if (ch === "/" && !inClass) {
        break;
      }
      escaped = ch === "\\";
    } else {
      escaped = false;
    }
    ++this.pos;
  }
  var pattern = this.input.slice(start, this.pos);
  ++this.pos;
  var flagsStart = this.pos;
  var flags = this.readWord1();
  if (this.containsEsc) {
    this.unexpected(flagsStart);
  }
  var state = this.regexpState || (this.regexpState = new RegExpValidationState(this));
  state.reset(start, pattern, flags);
  this.validateRegExpFlags(state);
  this.validateRegExpPattern(state);
  var value = null;
  try {
    value = new RegExp(pattern, flags);
  } catch (e) {
  }
  return this.finishToken(types$1.regexp, { pattern, flags, value });
};
pp.readInt = function(radix, len, maybeLegacyOctalNumericLiteral) {
  var allowSeparators = this.options.ecmaVersion >= 12 && len === void 0;
  var isLegacyOctalNumericLiteral = maybeLegacyOctalNumericLiteral && this.input.charCodeAt(this.pos) === 48;
  var start = this.pos, total = 0, lastCode = 0;
  for (var i2 = 0, e = len == null ? Infinity : len; i2 < e; ++i2, ++this.pos) {
    var code = this.input.charCodeAt(this.pos), val = void 0;
    if (allowSeparators && code === 95) {
      if (isLegacyOctalNumericLiteral) {
        this.raiseRecoverable(this.pos, "Numeric separator is not allowed in legacy octal numeric literals");
      }
      if (lastCode === 95) {
        this.raiseRecoverable(this.pos, "Numeric separator must be exactly one underscore");
      }
      if (i2 === 0) {
        this.raiseRecoverable(this.pos, "Numeric separator is not allowed at the first of digits");
      }
      lastCode = code;
      continue;
    }
    if (code >= 97) {
      val = code - 97 + 10;
    } else if (code >= 65) {
      val = code - 65 + 10;
    } else if (code >= 48 && code <= 57) {
      val = code - 48;
    } else {
      val = Infinity;
    }
    if (val >= radix) {
      break;
    }
    lastCode = code;
    total = total * radix + val;
  }
  if (allowSeparators && lastCode === 95) {
    this.raiseRecoverable(this.pos - 1, "Numeric separator is not allowed at the last of digits");
  }
  if (this.pos === start || len != null && this.pos - start !== len) {
    return null;
  }
  return total;
};
function stringToNumber(str, isLegacyOctalNumericLiteral) {
  if (isLegacyOctalNumericLiteral) {
    return parseInt(str, 8);
  }
  return parseFloat(str.replace(/_/g, ""));
}
function stringToBigInt(str) {
  if (typeof BigInt !== "function") {
    return null;
  }
  return BigInt(str.replace(/_/g, ""));
}
pp.readRadixNumber = function(radix) {
  var start = this.pos;
  this.pos += 2;
  var val = this.readInt(radix);
  if (val == null) {
    this.raise(this.start + 2, "Expected number in radix " + radix);
  }
  if (this.options.ecmaVersion >= 11 && this.input.charCodeAt(this.pos) === 110) {
    val = stringToBigInt(this.input.slice(start, this.pos));
    ++this.pos;
  } else if (isIdentifierStart(this.fullCharCodeAtPos())) {
    this.raise(this.pos, "Identifier directly after number");
  }
  return this.finishToken(types$1.num, val);
};
pp.readNumber = function(startsWithDot) {
  var start = this.pos;
  if (!startsWithDot && this.readInt(10, void 0, true) === null) {
    this.raise(start, "Invalid number");
  }
  var octal = this.pos - start >= 2 && this.input.charCodeAt(start) === 48;
  if (octal && this.strict) {
    this.raise(start, "Invalid number");
  }
  var next = this.input.charCodeAt(this.pos);
  if (!octal && !startsWithDot && this.options.ecmaVersion >= 11 && next === 110) {
    var val$1 = stringToBigInt(this.input.slice(start, this.pos));
    ++this.pos;
    if (isIdentifierStart(this.fullCharCodeAtPos())) {
      this.raise(this.pos, "Identifier directly after number");
    }
    return this.finishToken(types$1.num, val$1);
  }
  if (octal && /[89]/.test(this.input.slice(start, this.pos))) {
    octal = false;
  }
  if (next === 46 && !octal) {
    ++this.pos;
    this.readInt(10);
    next = this.input.charCodeAt(this.pos);
  }
  if ((next === 69 || next === 101) && !octal) {
    next = this.input.charCodeAt(++this.pos);
    if (next === 43 || next === 45) {
      ++this.pos;
    }
    if (this.readInt(10) === null) {
      this.raise(start, "Invalid number");
    }
  }
  if (isIdentifierStart(this.fullCharCodeAtPos())) {
    this.raise(this.pos, "Identifier directly after number");
  }
  var val = stringToNumber(this.input.slice(start, this.pos), octal);
  return this.finishToken(types$1.num, val);
};
pp.readCodePoint = function() {
  var ch = this.input.charCodeAt(this.pos), code;
  if (ch === 123) {
    if (this.options.ecmaVersion < 6) {
      this.unexpected();
    }
    var codePos = ++this.pos;
    code = this.readHexChar(this.input.indexOf("}", this.pos) - this.pos);
    ++this.pos;
    if (code > 1114111) {
      this.invalidStringToken(codePos, "Code point out of bounds");
    }
  } else {
    code = this.readHexChar(4);
  }
  return code;
};
pp.readString = function(quote) {
  var out = "", chunkStart = ++this.pos;
  for (; ; ) {
    if (this.pos >= this.input.length) {
      this.raise(this.start, "Unterminated string constant");
    }
    var ch = this.input.charCodeAt(this.pos);
    if (ch === quote) {
      break;
    }
    if (ch === 92) {
      out += this.input.slice(chunkStart, this.pos);
      out += this.readEscapedChar(false);
      chunkStart = this.pos;
    } else if (ch === 8232 || ch === 8233) {
      if (this.options.ecmaVersion < 10) {
        this.raise(this.start, "Unterminated string constant");
      }
      ++this.pos;
      if (this.options.locations) {
        this.curLine++;
        this.lineStart = this.pos;
      }
    } else {
      if (isNewLine(ch)) {
        this.raise(this.start, "Unterminated string constant");
      }
      ++this.pos;
    }
  }
  out += this.input.slice(chunkStart, this.pos++);
  return this.finishToken(types$1.string, out);
};
var INVALID_TEMPLATE_ESCAPE_ERROR = {};
pp.tryReadTemplateToken = function() {
  this.inTemplateElement = true;
  try {
    this.readTmplToken();
  } catch (err) {
    if (err === INVALID_TEMPLATE_ESCAPE_ERROR) {
      this.readInvalidTemplateToken();
    } else {
      throw err;
    }
  }
  this.inTemplateElement = false;
};
pp.invalidStringToken = function(position, message) {
  if (this.inTemplateElement && this.options.ecmaVersion >= 9) {
    throw INVALID_TEMPLATE_ESCAPE_ERROR;
  } else {
    this.raise(position, message);
  }
};
pp.readTmplToken = function() {
  var out = "", chunkStart = this.pos;
  for (; ; ) {
    if (this.pos >= this.input.length) {
      this.raise(this.start, "Unterminated template");
    }
    var ch = this.input.charCodeAt(this.pos);
    if (ch === 96 || ch === 36 && this.input.charCodeAt(this.pos + 1) === 123) {
      if (this.pos === this.start && (this.type === types$1.template || this.type === types$1.invalidTemplate)) {
        if (ch === 36) {
          this.pos += 2;
          return this.finishToken(types$1.dollarBraceL);
        } else {
          ++this.pos;
          return this.finishToken(types$1.backQuote);
        }
      }
      out += this.input.slice(chunkStart, this.pos);
      return this.finishToken(types$1.template, out);
    }
    if (ch === 92) {
      out += this.input.slice(chunkStart, this.pos);
      out += this.readEscapedChar(true);
      chunkStart = this.pos;
    } else if (isNewLine(ch)) {
      out += this.input.slice(chunkStart, this.pos);
      ++this.pos;
      switch (ch) {
        case 13:
          if (this.input.charCodeAt(this.pos) === 10) {
            ++this.pos;
          }
        case 10:
          out += "\n";
          break;
        default:
          out += String.fromCharCode(ch);
          break;
      }
      if (this.options.locations) {
        ++this.curLine;
        this.lineStart = this.pos;
      }
      chunkStart = this.pos;
    } else {
      ++this.pos;
    }
  }
};
pp.readInvalidTemplateToken = function() {
  for (; this.pos < this.input.length; this.pos++) {
    switch (this.input[this.pos]) {
      case "\\":
        ++this.pos;
        break;
      case "$":
        if (this.input[this.pos + 1] !== "{") {
          break;
        }
      // fall through
      case "`":
        return this.finishToken(types$1.invalidTemplate, this.input.slice(this.start, this.pos));
      case "\r":
        if (this.input[this.pos + 1] === "\n") {
          ++this.pos;
        }
      // fall through
      case "\n":
      case "\u2028":
      case "\u2029":
        ++this.curLine;
        this.lineStart = this.pos + 1;
        break;
    }
  }
  this.raise(this.start, "Unterminated template");
};
pp.readEscapedChar = function(inTemplate) {
  var ch = this.input.charCodeAt(++this.pos);
  ++this.pos;
  switch (ch) {
    case 110:
      return "\n";
    // 'n' -> '\n'
    case 114:
      return "\r";
    // 'r' -> '\r'
    case 120:
      return String.fromCharCode(this.readHexChar(2));
    // 'x'
    case 117:
      return codePointToString(this.readCodePoint());
    // 'u'
    case 116:
      return "	";
    // 't' -> '\t'
    case 98:
      return "\b";
    // 'b' -> '\b'
    case 118:
      return "\v";
    // 'v' -> '\u000b'
    case 102:
      return "\f";
    // 'f' -> '\f'
    case 13:
      if (this.input.charCodeAt(this.pos) === 10) {
        ++this.pos;
      }
    // '\r\n'
    case 10:
      if (this.options.locations) {
        this.lineStart = this.pos;
        ++this.curLine;
      }
      return "";
    case 56:
    case 57:
      if (this.strict) {
        this.invalidStringToken(
          this.pos - 1,
          "Invalid escape sequence"
        );
      }
      if (inTemplate) {
        var codePos = this.pos - 1;
        this.invalidStringToken(
          codePos,
          "Invalid escape sequence in template string"
        );
      }
    default:
      if (ch >= 48 && ch <= 55) {
        var octalStr = this.input.substr(this.pos - 1, 3).match(/^[0-7]+/)[0];
        var octal = parseInt(octalStr, 8);
        if (octal > 255) {
          octalStr = octalStr.slice(0, -1);
          octal = parseInt(octalStr, 8);
        }
        this.pos += octalStr.length - 1;
        ch = this.input.charCodeAt(this.pos);
        if ((octalStr !== "0" || ch === 56 || ch === 57) && (this.strict || inTemplate)) {
          this.invalidStringToken(
            this.pos - 1 - octalStr.length,
            inTemplate ? "Octal literal in template string" : "Octal literal in strict mode"
          );
        }
        return String.fromCharCode(octal);
      }
      if (isNewLine(ch)) {
        if (this.options.locations) {
          this.lineStart = this.pos;
          ++this.curLine;
        }
        return "";
      }
      return String.fromCharCode(ch);
  }
};
pp.readHexChar = function(len) {
  var codePos = this.pos;
  var n = this.readInt(16, len);
  if (n === null) {
    this.invalidStringToken(codePos, "Bad character escape sequence");
  }
  return n;
};
pp.readWord1 = function() {
  this.containsEsc = false;
  var word = "", first = true, chunkStart = this.pos;
  var astral = this.options.ecmaVersion >= 6;
  while (this.pos < this.input.length) {
    var ch = this.fullCharCodeAtPos();
    if (isIdentifierChar(ch, astral)) {
      this.pos += ch <= 65535 ? 1 : 2;
    } else if (ch === 92) {
      this.containsEsc = true;
      word += this.input.slice(chunkStart, this.pos);
      var escStart = this.pos;
      if (this.input.charCodeAt(++this.pos) !== 117) {
        this.invalidStringToken(this.pos, "Expecting Unicode escape sequence \\uXXXX");
      }
      ++this.pos;
      var esc = this.readCodePoint();
      if (!(first ? isIdentifierStart : isIdentifierChar)(esc, astral)) {
        this.invalidStringToken(escStart, "Invalid Unicode escape");
      }
      word += codePointToString(esc);
      chunkStart = this.pos;
    } else {
      break;
    }
    first = false;
  }
  return word + this.input.slice(chunkStart, this.pos);
};
pp.readWord = function() {
  var word = this.readWord1();
  var type = types$1.name;
  if (this.keywords.test(word)) {
    type = keywords[word];
  }
  return this.finishToken(type, word);
};
var version = "8.15.0";
Parser.acorn = {
  Parser,
  version,
  defaultOptions,
  Position,
  SourceLocation,
  getLineInfo,
  Node,
  TokenType,
  tokTypes: types$1,
  keywordTypes: keywords,
  TokContext,
  tokContexts: types,
  isIdentifierChar,
  isIdentifierStart,
  Token,
  isNewLine,
  lineBreak,
  lineBreakG,
  nonASCIIwhitespace
};
function parse3(input, options) {
  return Parser.parse(input, options);
}

// src/internal/conformance/lazy.ts
import { lstatSync as lstatSync2, readFileSync as readFileSync5, realpathSync as realpathSync3, statSync as statSync2 } from "node:fs";
import { isAbsolute as isAbsolute2, relative as relative3, resolve as resolve3, sep as sep3 } from "node:path";
import { pathToFileURL } from "node:url";
var LAZY_MARKERS = [
  "// @plugin-contract/lazy-entry",
  "// Zero-dependency lazy entry generated by @we-the-rebel-alliance/plugin-contract/lazy."
];
var CONTROL_CHAR_RE = /[\x00-\x1f\x7f]/;
var importCounter = 0;
function isInvalidRelPath(relEntry) {
  return relEntry.length === 0 || relEntry.trim() !== relEntry || CONTROL_CHAR_RE.test(relEntry) || isAbsolute2(relEntry);
}
function isOutsideDir(realDir, realTarget) {
  const rel = relative3(realDir, realTarget);
  return rel === "" || rel === ".." || rel.startsWith(`..${sep3}`) || isAbsolute2(rel);
}
function pathOrDanglingSymlinkExists(directory, relEntry) {
  if (CONTROL_CHAR_RE.test(relEntry)) return true;
  const rawParts = relEntry.split(/[\\/]+/);
  if (rawParts.some((part) => part === "..")) return true;
  const segments = rawParts.filter((part) => part.length > 0 && part !== ".");
  if (segments.length === 0) return true;
  let realDir;
  try {
    realDir = realpathSync3(directory);
  } catch {
    return false;
  }
  let cur = realDir;
  for (let idx = 0; idx < segments.length; idx += 1) {
    const part = segments[idx];
    cur = resolve3(cur, part);
    let ls;
    try {
      ls = lstatSync2(cur);
    } catch {
      return false;
    }
    if (ls.isSymbolicLink()) {
      try {
        const target = realpathSync3(cur);
        if (isOutsideDir(realDir, target)) return true;
      } catch {
        return true;
      }
    }
    if (idx === segments.length - 1) return true;
  }
  return false;
}
function parseJs(source) {
  try {
    return {
      ok: true,
      ast: parse3(source, { ecmaVersion: "latest", sourceType: "module", allowHashBang: true })
    };
  } catch {
    return { ok: false };
  }
}
var MAX_FOLDED_STRINGS = 16;
function unionStrings(a, b) {
  if (a.length === 0) return b.length <= MAX_FOLDED_STRINGS ? [...b] : b.slice(0, MAX_FOLDED_STRINGS);
  if (b.length === 0) return a.length <= MAX_FOLDED_STRINGS ? [...a] : a.slice(0, MAX_FOLDED_STRINGS);
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  for (const s of a) {
    if (!seen.has(s)) {
      seen.add(s);
      out.push(s);
      if (out.length >= MAX_FOLDED_STRINGS) return out;
    }
  }
  for (const s of b) {
    if (!seen.has(s)) {
      seen.add(s);
      out.push(s);
      if (out.length >= MAX_FOLDED_STRINGS) return out;
    }
  }
  return out;
}
function concatStrings(a, b) {
  if (a.length === 0 || b.length === 0) return [];
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  for (const x of a) {
    for (const y of b) {
      const s = x + y;
      if (!seen.has(s)) {
        seen.add(s);
        out.push(s);
        if (out.length >= MAX_FOLDED_STRINGS) return out;
      }
    }
  }
  return out;
}
function stringChildren(n) {
  switch (n.type) {
    case "ChainExpression":
      return n["expression"] && typeof n["expression"] === "object" ? [n["expression"]] : [];
    case "AwaitExpression":
      return n["argument"] && typeof n["argument"] === "object" ? [n["argument"]] : [];
    case "SequenceExpression":
      if (Array.isArray(n["expressions"]) && n["expressions"].length > 0) {
        const last = n["expressions"][n["expressions"].length - 1];
        return last && typeof last === "object" ? [last] : [];
      }
      return [];
    case "BinaryExpression":
      if (n["operator"] !== "+") return [];
      return n["left"] && typeof n["left"] === "object" && n["right"] && typeof n["right"] === "object" ? [n["left"], n["right"]] : [];
    case "ConditionalExpression":
      return [n["consequent"], n["alternate"]].filter((c) => Boolean(c && typeof c === "object"));
    case "LogicalExpression":
      return [n["left"], n["right"]].filter((c) => Boolean(c && typeof c === "object"));
    case "AssignmentExpression":
      if (n["operator"] !== "=") {
        return [n["left"], n["right"]].filter((c) => Boolean(c && typeof c === "object"));
      }
      return n["right"] && typeof n["right"] === "object" ? [n["right"]] : [];
    case "TemplateLiteral":
      return Array.isArray(n["expressions"]) ? n["expressions"].filter((e) => Boolean(e && typeof e === "object")) : [];
    default:
      return [];
  }
}
function staticStringValues(root, cache) {
  if (root === null || typeof root !== "object") return [];
  const start = root;
  const cached = cache.get(start);
  if (cached !== void 0) return cached;
  const stack = [{ node: start, phase: 0 }];
  while (stack.length > 0) {
    const frame = stack.pop();
    const n = frame.node;
    if (frame.phase === 0) {
      if (cache.has(n)) continue;
      if (n.type === "Literal") {
        cache.set(n, typeof n["value"] === "string" ? [n["value"]] : []);
        continue;
      }
      const children2 = stringChildren(n);
      if (children2.length === 0) {
        if (n.type === "TemplateLiteral" && Array.isArray(n["quasis"]) && n["quasis"].length === 1) {
          const cooked = n["quasis"][0]?.value?.cooked;
          cache.set(n, typeof cooked === "string" ? [cooked] : []);
        } else {
          cache.set(n, []);
        }
        continue;
      }
      stack.push({ node: n, phase: 1, children: children2 });
      for (const child of children2) {
        if (!cache.has(child)) stack.push({ node: child, phase: 0 });
      }
      continue;
    }
    const children = frame.children;
    if (n.type === "BinaryExpression") {
      cache.set(n, concatStrings(cache.get(children[0]) ?? [], cache.get(children[1]) ?? []));
    } else if (n.type === "TemplateLiteral") {
      const quasis = Array.isArray(n["quasis"]) ? n["quasis"] : [];
      let acc = [];
      const firstCooked = quasis[0]?.value?.cooked;
      if (typeof firstCooked !== "string") {
        cache.set(n, []);
        continue;
      }
      acc = [firstCooked];
      let ok = true;
      for (let i2 = 0; i2 < children.length; i2 += 1) {
        const exprVals = cache.get(children[i2]) ?? [];
        const qCooked = quasis[i2 + 1]?.value?.cooked;
        if (exprVals.length === 0 || typeof qCooked !== "string") {
          ok = false;
          break;
        }
        acc = concatStrings(concatStrings(acc, exprVals), [qCooked]);
      }
      cache.set(n, ok ? acc : []);
    } else if (n.type === "ConditionalExpression" || n.type === "LogicalExpression" || n.type === "AssignmentExpression") {
      let acc = [];
      for (const c of children) acc = unionStrings(acc, cache.get(c) ?? []);
      cache.set(n, acc);
    } else {
      cache.set(n, cache.get(children[0]) ?? []);
    }
  }
  return cache.get(start) ?? [];
}
function memberPropNames(node, strCache) {
  const prop = node["property"];
  if (prop === null || typeof prop !== "object") return [];
  if (!node["computed"] && prop.type === "Identifier" && typeof prop["name"] === "string") return [prop["name"]];
  if (node["computed"]) return staticStringValues(prop, strCache);
  return [];
}
function hasAnyProp(names, targets) {
  for (const name of names) {
    if (targets.includes(name)) return true;
  }
  return false;
}
function calleeChildren(cur, strCache) {
  switch (cur.type) {
    case "MemberExpression": {
      const names = memberPropNames(cur, strCache);
      if (hasAnyProp(names, ["call", "apply", "bind"]) && cur["object"] && typeof cur["object"] === "object") {
        return [cur["object"]];
      }
      return [];
    }
    case "CallExpression": {
      const inner = cur["callee"];
      if (!inner || typeof inner !== "object") return [];
      const found = [];
      const walk = [inner];
      const seen = /* @__PURE__ */ new Set();
      while (walk.length > 0) {
        const w = walk.pop();
        if (seen.has(w)) continue;
        seen.add(w);
        switch (w.type) {
          case "MemberExpression": {
            const names = memberPropNames(w, strCache);
            if (hasAnyProp(names, ["bind", "call", "apply"]) && w["object"] && typeof w["object"] === "object") {
              found.push(w["object"]);
            }
            break;
          }
          case "ChainExpression":
            if (w["expression"] && typeof w["expression"] === "object") walk.push(w["expression"]);
            break;
          case "AwaitExpression":
            if (w["argument"] && typeof w["argument"] === "object") walk.push(w["argument"]);
            break;
          case "SequenceExpression":
            if (Array.isArray(w["expressions"]) && w["expressions"].length > 0) {
              const last = w["expressions"][w["expressions"].length - 1];
              if (last && typeof last === "object") walk.push(last);
            }
            break;
          case "ConditionalExpression":
            if (w["consequent"] && typeof w["consequent"] === "object") walk.push(w["consequent"]);
            if (w["alternate"] && typeof w["alternate"] === "object") walk.push(w["alternate"]);
            break;
          case "LogicalExpression":
            if (w["left"] && typeof w["left"] === "object") walk.push(w["left"]);
            if (w["right"] && typeof w["right"] === "object") walk.push(w["right"]);
            break;
          case "AssignmentExpression":
            if (w["operator"] !== "=" && w["left"] && typeof w["left"] === "object") walk.push(w["left"]);
            if (w["right"] && typeof w["right"] === "object") walk.push(w["right"]);
            break;
        }
      }
      return found;
    }
    case "ChainExpression":
      return cur["expression"] && typeof cur["expression"] === "object" ? [cur["expression"]] : [];
    case "AwaitExpression":
      return cur["argument"] && typeof cur["argument"] === "object" ? [cur["argument"]] : [];
    case "SequenceExpression":
      if (Array.isArray(cur["expressions"]) && cur["expressions"].length > 0) {
        const last = cur["expressions"][cur["expressions"].length - 1];
        return last && typeof last === "object" ? [last] : [];
      }
      return [];
    case "ConditionalExpression":
      return [cur["consequent"], cur["alternate"]].filter((c) => Boolean(c && typeof c === "object"));
    case "LogicalExpression":
      return [cur["left"], cur["right"]].filter((c) => Boolean(c && typeof c === "object"));
    case "AssignmentExpression":
      if (cur["operator"] !== "=") {
        return [cur["left"], cur["right"]].filter((c) => Boolean(c && typeof c === "object"));
      }
      return cur["right"] && typeof cur["right"] === "object" ? [cur["right"]] : [];
    default:
      return [];
  }
}
function isRequireCallee(node, strCache, reqCache) {
  if (node === null || typeof node !== "object") return false;
  const start = node;
  const cached = reqCache.get(start);
  if (cached !== void 0) return cached;
  const stack = [{ node: start, phase: 0 }];
  while (stack.length > 0) {
    const frame = stack.pop();
    const cur = frame.node;
    if (frame.phase === 0) {
      if (reqCache.has(cur)) continue;
      if (cur.type === "Identifier") {
        reqCache.set(cur, cur["name"] === "require");
        continue;
      }
      if (cur.type === "MemberExpression" && memberPropNames(cur, strCache).includes("require")) {
        reqCache.set(cur, true);
        continue;
      }
      const children2 = calleeChildren(cur, strCache);
      if (children2.length === 0) {
        reqCache.set(cur, false);
        continue;
      }
      stack.push({ node: cur, phase: 1, children: children2 });
      for (const child of children2) {
        if (!reqCache.has(child)) stack.push({ node: child, phase: 0 });
      }
      continue;
    }
    const children = frame.children;
    reqCache.set(cur, children.some((c) => reqCache.get(c) === true));
  }
  return reqCache.get(start) === true;
}
function isPluginJsSource(node) {
  if (node === null || typeof node !== "object") return false;
  const n = node;
  if (n.type === "Literal" && n["value"] === "./plugin.js") return true;
  if (n.type === "TemplateLiteral" && Array.isArray(n["expressions"]) && n["expressions"].length === 0 && Array.isArray(n["quasis"]) && n["quasis"].length === 1) {
    const quasi = n["quasis"][0];
    return quasi.value?.cooked === "./plugin.js";
  }
  return false;
}
function scanAst(source) {
  const parsed = parseJs(source);
  if (!parsed.ok) {
    return { staticImports: ["unparseable JavaScript module"], hasPluginImport: false };
  }
  let hasImport = false;
  let hasExportFrom = false;
  let hasRequire = false;
  let hasPluginImport = false;
  const strCache = /* @__PURE__ */ new Map();
  const reqCache = /* @__PURE__ */ new Map();
  const stack = [parsed.ast];
  while (stack.length > 0) {
    const node = stack.pop();
    switch (node.type) {
      case "ImportDeclaration":
        hasImport = true;
        break;
      case "ExportAllDeclaration":
        hasExportFrom = true;
        break;
      case "ExportNamedDeclaration":
        if (node["source"] !== null && node["source"] !== void 0) hasExportFrom = true;
        break;
      case "CallExpression":
      case "NewExpression":
        if (!hasRequire && isRequireCallee(node["callee"], strCache, reqCache)) hasRequire = true;
        break;
      case "TaggedTemplateExpression":
        if (!hasRequire && isRequireCallee(node["tag"], strCache, reqCache)) hasRequire = true;
        break;
      case "ImportExpression":
        if (isPluginJsSource(node["source"])) hasPluginImport = true;
        break;
    }
    for (const key of Object.keys(node)) {
      if (key === "type" || key === "start" || key === "end") continue;
      const val = node[key];
      if (Array.isArray(val)) {
        for (let idx = 0; idx < val.length; idx += 1) {
          const item = val[idx];
          if (item !== null && typeof item === "object" && typeof item.type === "string") {
            stack.push(item);
          }
        }
      } else if (val !== null && typeof val === "object" && typeof val.type === "string") {
        stack.push(val);
      }
    }
  }
  const staticImports = [];
  if (hasImport) staticImports.push("static import statement");
  if (hasExportFrom) staticImports.push("static export ... from statement");
  if (hasRequire) staticImports.push("require() call");
  return { staticImports, hasPluginImport };
}
function findStaticImports(source) {
  return scanAst(source).staticImports;
}
function isLazyStubSource(source) {
  const trimmed = source.trimStart();
  if (LAZY_MARKERS.some((marker) => trimmed.startsWith(marker))) return true;
  const scanned = scanAst(source);
  if (scanned.staticImports.length > 0) return false;
  return scanned.hasPluginImport;
}
function resolveInsideFile(directory, relEntry) {
  if (isInvalidRelPath(relEntry)) {
    return { ok: false, reason: `${relEntry} must be a relative path inside ${directory}` };
  }
  let realDir;
  let realTarget;
  try {
    realDir = realpathSync3(directory);
    realTarget = realpathSync3(resolve3(realDir, relEntry));
  } catch {
    return { ok: false, reason: `${relEntry} does not exist inside ${directory}` };
  }
  if (isOutsideDir(realDir, realTarget)) {
    return { ok: false, reason: `${relEntry} resolves outside ${directory}` };
  }
  if (!statSync2(realTarget).isFile()) {
    return { ok: false, reason: `${relEntry} is not a regular file` };
  }
  return { ok: true, path: realTarget };
}
function detectLazyDistEntry(directory) {
  const indexRes = resolveInsideFile(directory, "dist/index.js");
  const pluginRes = resolveInsideFile(directory, "dist/plugin.js");
  if (!indexRes.ok || !pluginRes.ok) return void 0;
  try {
    const source = readFileSync5(indexRes.path, "utf8");
    return isLazyStubSource(source) ? "dist/plugin.js" : void 0;
  } catch {
    return void 0;
  }
}
function isLazyIndexFile(directory) {
  const indexRes = resolveInsideFile(directory, "dist/index.js");
  if (!indexRes.ok) return false;
  try {
    return isLazyStubSource(readFileSync5(indexRes.path, "utf8"));
  } catch {
    return false;
  }
}
function unwrapDefault(mod) {
  if (mod === null || typeof mod !== "object") return void 0;
  const record = mod;
  const candidate = record["default"] ?? record["plugin"] ?? record;
  if (candidate === null || typeof candidate !== "object") return void 0;
  if (typeof candidate.setup !== "function") return void 0;
  return candidate;
}
async function importFresh(filePath) {
  const mtime = statSync2(filePath).mtimeMs;
  importCounter += 1;
  return import(`${pathToFileURL(filePath).href}?v=${mtime}&n=${importCounter}`);
}
async function checkLazyStatus(stub, stubRel) {
  let statusHandler;
  const noopHandle = { dispose: async () => void 0 };
  const ctx = {
    app: { version: SUPPORTED_HOST },
    options: void 0,
    storage: {
      get: async () => void 0,
      set: async () => void 0,
      remove: async () => void 0
    },
    mcp: {
      transform: async () => noopHandle,
      list: async () => ({ data: [] }),
      reload: async () => void 0
    },
    integration: {
      transform: async () => noopHandle,
      list: async () => ({ data: [] }),
      reload: async () => void 0,
      connection: { active: async () => void 0 }
    },
    rpc: {
      register: async (_spec, handlers) => {
        if (typeof handlers["status"] === "function") {
          statusHandler = handlers["status"];
        }
        return noopHandle;
      }
    },
    tool: { transform: async () => noopHandle },
    skill: { transform: async () => noopHandle },
    agent: { transform: async () => noopHandle },
    permission: { hook: async () => noopHandle },
    session: { hook: async () => noopHandle },
    event: {
      subscribe: () => ({
        async *[Symbol.asyncIterator]() {
        }
      })
    }
  };
  const stop = await stub.setup(ctx);
  try {
    if (statusHandler === void 0) {
      return [
        error("T1.lazy-status", `${stubRel} did not register a sleeping status RPC handler`, {
          path: stubRel,
          fix: "Generate dist/index.js with buildLazyStubSource so status answers needs_sign_in before waking."
        })
      ];
    }
    const result = await statusHandler({ sessionID: "lazy-check", input: {} }, {});
    const state = typeof result === "object" && result !== null ? result["state"] : void 0;
    if (state !== "needs_sign_in") {
      return [
        error("T1.lazy-status", `${stubRel} sleeping status returned state ${JSON.stringify(state)}, expected "needs_sign_in"`, {
          path: stubRel,
          fix: 'Ensure the sleeping stub reports state: "needs_sign_in" when no account is connected.'
        })
      ];
    }
    return [];
  } finally {
    if (typeof stop === "function") await stop();
    else if (stop !== null && typeof stop === "object" && typeof stop.dispose === "function") {
      await stop.dispose();
    }
  }
}
async function lazyStubFindings(directory, awakeEntryRel, stubRel = "dist/index.js") {
  const stubCheck = resolveInsideFile(directory, stubRel);
  if (!stubCheck.ok) {
    if (isInvalidRelPath(stubRel) || pathOrDanglingSymlinkExists(directory, stubRel)) {
      return [
        error("T1.lazy-zero-imports", `${stubRel} is not a valid file inside the plugin directory: ${stubCheck.reason}`, {
          path: stubRel,
          fix: "Write dist/index.js as a regular file inside the plugin directory."
        })
      ];
    }
    return [];
  }
  const stubPath = stubCheck.path;
  const findings = [];
  let source = "";
  try {
    source = readFileSync5(stubPath, "utf8");
  } catch (cause) {
    return [
      error("T1.lazy-zero-imports", `could not read ${stubRel}: ${cause instanceof Error ? cause.message : String(cause)}`, {
        path: stubRel,
        fix: "Build the plugin before running plugin-kit check."
      })
    ];
  }
  const staticImports = findStaticImports(source);
  if (staticImports.length > 0) {
    findings.push(
      error("T1.lazy-zero-imports", `${stubRel} must stay zero-import while asleep, found ${staticImports.join(", ")}`, {
        path: stubRel,
        fix: "Generate dist/index.js with buildLazyStubSource so the awake bundle loads only after sign-in."
      })
    );
  }
  let stubModule;
  try {
    stubModule = unwrapDefault(await importFresh(stubPath));
  } catch (cause) {
    findings.push(
      error("T1.lazy-status", `${stubRel} failed to import: ${cause instanceof Error ? cause.message : String(cause)}`, {
        path: stubRel,
        fix: "Rebuild dist/index.js as a valid zero-import ESM module exporting default { id, setup }."
      })
    );
    return findings;
  }
  if (stubModule === void 0) {
    findings.push(
      error("T1.lazy-status", `${stubRel} exports no { setup } plugin entry`, {
        path: stubRel,
        fix: "Generate dist/index.js with buildLazyStubSource."
      })
    );
    return findings;
  }
  try {
    findings.push(...await checkLazyStatus(stubModule, stubRel));
  } catch (cause) {
    findings.push(
      error("T1.lazy-status", `${stubRel} sleeping setup/status threw: ${cause instanceof Error ? cause.message : String(cause)}`, {
        path: stubRel,
        fix: "Fix the sleeping stub so setup() and status succeed with no connected account."
      })
    );
  }
  const awakeCheck = resolveInsideFile(directory, awakeEntryRel);
  if (!awakeCheck.ok) {
    if (isInvalidRelPath(awakeEntryRel) || pathOrDanglingSymlinkExists(directory, awakeEntryRel)) {
      findings.push(
        error("T1.lazy-oauth-parity", `${awakeEntryRel} is not a valid file inside the plugin directory: ${awakeCheck.reason}`, {
          path: awakeEntryRel,
          fix: "Pass a relative path to a regular file inside the plugin directory, such as dist/plugin.js."
        })
      );
    }
    return findings;
  }
  let awakeModule;
  try {
    awakeModule = unwrapDefault(await importFresh(awakeCheck.path));
  } catch (cause) {
    findings.push(
      warning("T1.lazy-oauth-parity", `could not import ${awakeEntryRel} for sleeping parity check: ${cause instanceof Error ? cause.message : String(cause)}`, {
        path: awakeEntryRel,
        fix: "Run assertLazySignInParity in the plugin's own test suite to verify sleeping vs awake sign-in parity."
      })
    );
    return findings;
  }
  if (awakeModule === void 0) {
    findings.push(
      error("T1.lazy-oauth-parity", `${awakeEntryRel} exports no { setup } plugin entry`, {
        path: awakeEntryRel,
        fix: "Build the awake bundle with default { id, setup } export."
      })
    );
    return findings;
  }
  try {
    const diffs = await diffLazySignIn({ asleepEntry: stubModule, awakeEntry: awakeModule, options: void 0 });
    for (const diff of diffs) {
      findings.push(
        error("T1.lazy-oauth-parity", `sleeping sign-in differs from ${awakeEntryRel}: ${diff}`, {
          path: stubRel,
          fix: "Pass the exact awake oauth/method fields (for example mcpOAuthConfig) to buildLazyStubSource and assert parity with assertLazySignInParity."
        })
      );
    }
  } catch (cause) {
    findings.push(
      warning("T1.lazy-oauth-parity", `could not run sleeping sign-in parity against ${awakeEntryRel} with empty options: ${cause instanceof Error ? cause.message : String(cause)}`, {
        path: awakeEntryRel,
        fix: "Call assertLazySignInParity({ asleepEntry, awakeEntry, options }) in the plugin's own test suite with the plugin's options."
      })
    );
  }
  return findings;
}

// src/internal/conformance/shortfalls.ts
var plain5 = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
var SHORTFALL_KEYS = ["what", "fix", "signIn"];
function shortfallProblems(value, where) {
  if (!plain5(value)) return [`${where} must be an object with what and fix`];
  const problems = [];
  for (const key of Object.keys(value)) if (!SHORTFALL_KEYS.includes(key)) problems.push(`${where} carries ${key}, which contract \xA712 does not define`);
  const what = value["what"];
  if (typeof what !== "string" || what.trim() === "" || what.length > REASON_MAX || /[\u0000-\u001f\u007f]/.test(what)) {
    problems.push(`${where}.what must be one non-empty line of at most ${REASON_MAX} characters`);
  }
  if (!SHORTFALL_FIXES.includes(value["fix"])) {
    problems.push(`${where}.fix is ${JSON.stringify(value["fix"])}, not one of ${SHORTFALL_FIXES.join(", ")}`);
  }
  const signIn = value["signIn"];
  if (signIn !== void 0 && !plain5(signIn)) problems.push(`${where}.signIn must be an object of the plugin's own sign-in answers`);
  return problems;
}
function refusalFindings(manifest, recorded, aliases) {
  const findings = [];
  for (const [index, item] of (recorded ?? []).entries()) {
    const where = `refusals[${index}]`;
    const code = item.code;
    if (typeof code !== "string" || !ERROR_CODES.includes(code)) {
      findings.push(error("refusals.code", `${where} answers ${String(code)}, which is not in the contract's error table`, { path: "fixtures/conformance.json" }));
      continue;
    }
    if (code !== "SCOPE_MISSING") {
      if (item.shortfall !== void 0) {
        findings.push(error("refusals.code", `${where} carries a shortfall and answers ${code}: a shortfall belongs to SCOPE_MISSING`, { path: "fixtures/conformance.json" }));
      }
      continue;
    }
    const method = typeof item.method === "string" ? item.method : "";
    if (manifest.methods[method] === void 0) findings.push(error("refusals.method", `${where} names ${String(item.method)}, which is not a declared method`, { path: "fixtures/conformance.json" }));
    else if (methodAccounts(manifest.methods[method]) !== "optional") findings.push(error("refusals.method", `${where} names ${method}, which takes no account, so no account's scope can be missing`, { path: `capabilities.methods.${method}.accounts` }));
    if (typeof item.account !== "string" || !aliases.includes(item.account)) {
      findings.push(error("refusals.account", `${where} names ${String(item.account)}, which is not an alias the fixture records`, { path: "fixtures/conformance.json" }));
    }
    if (item.shortfall === void 0) {
      findings.push(
        error("refusals.shortfall", `${where} records SCOPE_MISSING without a shortfall: a host cannot say what the account lacks or what allows it`, {
          path: "fixtures/conformance.json",
          fix: "Record the account and its shortfall { what, fix } beside the refusal."
        })
      );
      continue;
    }
    const problems = shortfallProblems(item.shortfall, `${where}.shortfall`);
    for (const problem of problems) findings.push(error("refusals.shortfall", problem, { path: "fixtures/conformance.json" }));
    if (problems.length === 0) {
      const secrets = secretKinds(JSON.stringify(item.shortfall));
      if (secrets.length > 0) findings.push(error("refusals.secret", `${where}.shortfall carries a secret (${secrets.join(", ")}): a host shows it to a person`, { path: "fixtures/conformance.json" }));
    }
  }
  return findings;
}

// src/internal/conformance/status.ts
var plain6 = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
function busFindings(manifest, recorded, options = {}) {
  const findings = [];
  const declared = Object.keys(manifest.events);
  const emitted = (recorded?.emitted ?? []).filter((event) => typeof event === "string");
  if (recorded?.emitted === void 0) {
    if (declared.length > 0) {
      findings.push(
        options.record === true ? warning("events.recorded", `${manifest.plugin.name} declares ${declared.join(", ")} and records none`, { path: "fixtures/conformance.json" }) : error("events.recorded", `${manifest.plugin.name} declares ${declared.join(", ")} and records none: a declared event is one the plugin emits`, {
          path: "fixtures/conformance.json",
          fix: "Emit each declared event in a test and record it, or remove the declaration."
        })
      );
    }
    return findings;
  }
  for (const event of emitted) {
    if (!BUS_EVENTS.includes(event)) findings.push(error("events.declared", `the fixture records the bus event ${event}, which \xA710 does not define`, { path: "fixtures/conformance.json" }));
    else if (!declared.includes(event)) findings.push(error("events.declared", `the plugin emits ${event}, and capabilities.events does not declare it`, { path: `capabilities.events.${event}`, fix: `Add "${event}": {} to capabilities.events.` }));
  }
  for (const event of declared) {
    if (!emitted.includes(event)) findings.push(error("events.emitted", `${manifest.plugin.name} declares ${event} and no recorded test emitted it`, { path: `capabilities.events.${event}`, fix: "Emit it where the contract says it belongs, and record it, or remove the declaration." }));
  }
  return findings;
}
var STATUS_KEYS = ["name", "version", "host", "state", "accounts", "unguardedAgents", "nextStep"];
var ACCOUNT_KEYS = ["alias", "state", "integrationID", "server", "credentials", "owner", "reason", "shortfalls"];
var ACCOUNT_IDENTITY_KEYS = ["integrationID", "server"];
var CREDENTIAL_KEYS = ["credentialID", "active", "email", "workspace", "user"];
var CREDENTIAL_STRING_KEYS = ["credentialID", "email", "workspace", "user"];
var HOST_KEYS = ["version", "range", "tested", "note"];
function statusFindings(manifest, version2, answer, aliases) {
  if (!plain6(answer)) return [error("status.shape", "the fixture records no status answer", { path: "fixtures/conformance.json" })];
  const findings = [];
  for (const key of Object.keys(answer)) if (!STATUS_KEYS.includes(key)) findings.push(error("status.shape", `status carries ${key}, which contract \xA711 does not define`, { path: "fixtures/conformance.json" }));
  if (answer["name"] !== manifest.plugin.name) findings.push(error("status.name", `status names ${JSON.stringify(answer["name"])}, not ${manifest.plugin.name}`, { path: "fixtures/conformance.json" }));
  if (answer["version"] !== version2) findings.push(error("status.version", `status names version ${JSON.stringify(answer["version"])}, not the installed ${version2}`, { path: "fixtures/conformance.json" }));
  if (!["ready", "needs_sign_in", "error"].includes(String(answer["state"]))) findings.push(error("status.state", `status is ${JSON.stringify(answer["state"])}, not ready, needs_sign_in or error`, { path: "fixtures/conformance.json" }));
  if (!Array.isArray(answer["unguardedAgents"]) || answer["unguardedAgents"].some((agent) => typeof agent !== "string" || agent.length === 0 || agent.length > 64)) {
    findings.push(error("status.shape", "status.unguardedAgents must be a list of agent names", { path: "fixtures/conformance.json" }));
  }
  if (answer["nextStep"] !== null && answer["nextStep"] !== void 0 && (typeof answer["nextStep"] !== "string" || answer["nextStep"].length > 200)) {
    findings.push(error("status.shape", "status.nextStep must be one line of at most 200 characters, or null", { path: "fixtures/conformance.json" }));
  }
  const leading = typeof answer["nextStep"] === "string" ? /^([A-Z][A-Z0-9_]+):/.exec(answer["nextStep"])?.[1] : void 0;
  if (leading !== void 0 && !ERROR_CODES.includes(leading) && !Object.hasOwn(manifest.errors ?? {}, leading)) {
    findings.push(error("status.code", `status.nextStep starts with ${leading}, which is neither in the contract's error table nor declared in capabilities.errors`, { path: "capabilities.errors", fix: `Declare ${leading} in capabilities.errors with surface "status" and its meaning, or use a code from the contract's table.` }));
  }
  const host = answer["host"];
  if (!plain6(host)) findings.push(error("status.host", "status.host must be { version, range, tested }", { path: "fixtures/conformance.json" }));
  else {
    for (const key of Object.keys(host)) if (!HOST_KEYS.includes(key)) findings.push(error("status.host", `status.host carries ${key}, which contract \xA711 does not define`, { path: "fixtures/conformance.json" }));
    if (typeof host["version"] !== "string" || host["version"].length === 0) findings.push(error("status.host", "status.host.version must name the OpenCode release it ran on", { path: "fixtures/conformance.json" }));
    if (host["range"] !== OPENCODE_RANGE) findings.push(error("status.host", `status.host.range is ${JSON.stringify(host["range"])}, and the manifest's is ${OPENCODE_RANGE}`, { path: "fixtures/conformance.json" }));
    if (!Array.isArray(host["tested"]) || JSON.stringify(host["tested"]) !== JSON.stringify(manifest.plugin.host.tested)) findings.push(error("status.host", "status.host.tested must list the releases CI ran", { path: "fixtures/conformance.json" }));
    if (host["note"] !== void 0 && (typeof host["note"] !== "string" || host["note"].length === 0 || host["note"].length > 300)) {
      findings.push(error("status.host", "status.host.note must be one non-empty line of at most 300 characters", { path: "fixtures/conformance.json" }));
    }
  }
  const accounts = answer["accounts"];
  if (!Array.isArray(accounts)) findings.push(error("status.accounts", "status.accounts must be a list, one entry per alias", { path: "fixtures/conformance.json" }));
  else {
    const seen = /* @__PURE__ */ new Set();
    for (const [index, entry] of accounts.entries()) {
      if (!plain6(entry)) {
        findings.push(error("status.accounts", `status.accounts[${index}] must be an object with an alias and a state`, { path: "fixtures/conformance.json" }));
        continue;
      }
      for (const key of Object.keys(entry)) if (!ACCOUNT_KEYS.includes(key)) findings.push(error("status.accounts", `status.accounts[${index}] carries ${key}, which contract \xA711 does not define`, { path: "fixtures/conformance.json" }));
      const alias = entry["alias"];
      if (typeof alias !== "string" || !(aliases.length === 0 || aliases.includes(alias))) findings.push(error("status.accounts", `status.accounts[${index}] names ${JSON.stringify(alias)}, which the fixture does not record as an alias`, { path: "fixtures/conformance.json" }));
      else if (seen.has(alias)) findings.push(error("status.accounts", `status lists ${alias} twice`, { path: "fixtures/conformance.json" }));
      else seen.add(alias);
      if (!ACCOUNT_STATES.includes(entry["state"])) findings.push(error("status.accounts", `status.accounts[${index}].state is ${JSON.stringify(entry["state"])}, not ${ACCOUNT_STATES.join(", ")}`, { path: "fixtures/conformance.json" }));
      for (const key of ACCOUNT_IDENTITY_KEYS) {
        const value = entry[key];
        if (value !== void 0 && (typeof value !== "string" || value.length === 0 || value.length > IDENTITY_MAX || /[\u0000-\u001f\u007f]/.test(value))) {
          findings.push(error("status.accounts", `status.accounts[${index}].${key} must be one non-empty line of at most ${IDENTITY_MAX} characters`, { path: "fixtures/conformance.json" }));
        }
      }
      const credentials = entry["credentials"];
      if (credentials !== void 0) {
        if (!Array.isArray(credentials) || credentials.length === 0) {
          findings.push(error("status.accounts", `status.accounts[${index}].credentials must be a non-empty list of the alias's credentials`, { path: "fixtures/conformance.json" }));
        } else {
          const ids = /* @__PURE__ */ new Set();
          let active = 0;
          for (const [position, credential] of credentials.entries()) {
            const at2 = `status.accounts[${index}].credentials[${position}]`;
            if (!plain6(credential)) {
              findings.push(error("status.accounts", `${at2} must be an object with a credentialID and active`, { path: "fixtures/conformance.json" }));
              continue;
            }
            for (const key of Object.keys(credential)) {
              if (!CREDENTIAL_KEYS.includes(key)) findings.push(error("status.accounts", `${at2} carries ${key}, which contract \xA711 does not define`, { path: "fixtures/conformance.json" }));
            }
            for (const key of CREDENTIAL_STRING_KEYS) {
              const value = credential[key];
              if (value === void 0) {
                if (key === "credentialID") findings.push(error("status.accounts", `${at2}.credentialID is required`, { path: "fixtures/conformance.json" }));
                continue;
              }
              if (typeof value !== "string" || value.length === 0 || value.length > IDENTITY_MAX || /[\u0000-\u001f\u007f]/.test(value)) {
                findings.push(error("status.accounts", `${at2}.${key} must be one non-empty line of at most ${IDENTITY_MAX} characters`, { path: "fixtures/conformance.json" }));
              } else if (key === "credentialID") {
                if (ids.has(value)) findings.push(error("status.accounts", `${at2}.credentialID repeats ${value}`, { path: "fixtures/conformance.json" }));
                else ids.add(value);
              }
            }
            if (typeof credential["active"] !== "boolean") findings.push(error("status.accounts", `${at2}.active must be true or false`, { path: "fixtures/conformance.json" }));
            else if (credential["active"]) active++;
          }
          if (active > 1) findings.push(error("status.accounts", `status.accounts[${index}] has ${active} active credentials, and at most one may be active`, { path: "fixtures/conformance.json" }));
        }
      }
      if (entry["reason"] !== void 0 && (typeof entry["reason"] !== "string" || entry["reason"].length > REASON_MAX)) {
        findings.push(error("status.accounts", `status.accounts[${index}].reason must be one string of at most ${REASON_MAX} characters`, { path: "fixtures/conformance.json" }));
      }
      const shortfalls = entry["shortfalls"];
      if (shortfalls !== void 0) {
        if (!Array.isArray(shortfalls) || shortfalls.length === 0) {
          findings.push(error("status.shortfalls", `status.accounts[${index}].shortfalls must be a non-empty list of what the account cannot do yet`, { path: "fixtures/conformance.json" }));
        } else {
          for (const [position, shortfall] of shortfalls.entries()) {
            for (const problem of shortfallProblems(shortfall, `status.accounts[${index}].shortfalls[${position}]`)) {
              findings.push(error("status.shortfalls", problem, { path: "fixtures/conformance.json" }));
            }
          }
        }
      }
      if (entry["owner"] !== void 0) findings.push(...ownerProblems(entry["owner"], `status.accounts[${index}].owner`).map((problem) => error("status.accounts", problem, { path: "fixtures/conformance.json" })));
    }
    for (const alias of aliases) if (!seen.has(alias)) findings.push(error("status.accounts", `status lists no account ${alias}, and the fixture records it`, { path: "fixtures/conformance.json" }));
  }
  const secrets = secretKinds(JSON.stringify(answer));
  if (secrets.length > 0) findings.push(error("status.secret", `status carries a secret (${secrets.join(", ")}): status and logs never carry credentials`, { path: "fixtures/conformance.json" }));
  return findings;
}

// src/internal/conformance/tokens.ts
var CLAIMS_VERSION = 2;
var CLAIM_TYP = /^(?:[a-z][a-z0-9-]*-)?resource\+jwt$/;
var ALLOWED_CLAIMS = /* @__PURE__ */ new Set([
  "iss",
  "aud",
  "sub",
  "jti",
  "iat",
  "exp",
  "hst",
  "ses",
  "agt",
  "on_behalf_of",
  "project",
  "project_role",
  "role",
  "org",
  "org_domain",
  "teams",
  "plan",
  "app",
  "scope",
  "tenancy",
  "rev",
  "cnf",
  "grant_id",
  "grant_rev",
  "grants",
  "cv",
  "src",
  "device_kind",
  "email",
  "email_verified",
  "typ"
]);
var REQUIRED_PROJECT_CLAIMS = ["sub", "agt", "on_behalf_of", "project", "project_role", "cv", "grants"];
var plain7 = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
function statusForCode(code) {
  switch (code) {
    case "NEEDS_SIGN_IN":
      return 401;
    case "PERMISSION_DENIED":
      return 403;
    case "INPUT_INVALID":
      return 400;
    case "HOST_UNTESTED":
      return 501;
    default:
      return 502;
  }
}
function claimFindings(recorded, hasProjectCase) {
  if (recorded === void 0) return [];
  const findings = [];
  const claims = recorded.claims;
  if (claims === void 0) {
    if ((recorded.cases ?? []).length > 0) {
      findings.push(
        error("T1.claim-contract", "the fixture records resourceToken cases without a claims block", {
          path: "fixtures/conformance.json",
          fix: 'Record "resourceToken.claims": { "version": 2, "typ": "resource+jwt", "denyUnknownFields": true, "fields": [...] }.'
        })
      );
    }
    return findings;
  }
  const version2 = claims.version;
  if (!Number.isInteger(version2) || version2 < 1) {
    findings.push(error("T1.claim-contract", `resourceToken.claims.version is ${JSON.stringify(version2)}, not a positive integer claim-contract version`, { path: "fixtures/conformance.json" }));
  } else if (hasProjectCase && version2 < CLAIMS_VERSION) {
    findings.push(
      error("T1.claim-contract", `project-scoped resourceToken cases require claim version ${CLAIMS_VERSION}, and the fixture records ${String(version2)}`, {
        path: "fixtures/conformance.json",
        fix: "Mint project-scoped tokens with claim version 2 (cv: 2) and record that version."
      })
    );
  }
  if (typeof claims.typ !== "string" || !CLAIM_TYP.test(claims.typ)) {
    findings.push(error("T1.claim-contract", `resourceToken.claims.typ is ${JSON.stringify(claims.typ)}, not a resource+jwt token type`, { path: "fixtures/conformance.json" }));
  }
  if (claims.denyUnknownFields !== true) {
    findings.push(
      error("T1.claim-contract", "the fixture does not declare denyUnknownFields: true for the host broker and Identity claim wire", {
        path: "fixtures/conformance.json",
        fix: "Record denyUnknownFields: true, matching the strict broker and mint request bodies."
      })
    );
  }
  if (claims.fields !== void 0) {
    if (!Array.isArray(claims.fields) || claims.fields.some((field) => typeof field !== "string" || !ALLOWED_CLAIMS.has(field))) {
      const unknown = Array.isArray(claims.fields) ? claims.fields.filter((field) => typeof field !== "string" || !ALLOWED_CLAIMS.has(field)) : [claims.fields];
      findings.push(error("T1.claim-contract", `resourceToken.claims.fields names fields outside the claim contract: ${unknown.map((field) => JSON.stringify(field)).join(", ")}`, { path: "fixtures/conformance.json" }));
    } else if (new Set(claims.fields).size !== claims.fields.length) {
      findings.push(error("T1.claim-contract", "resourceToken.claims.fields repeats a claim", { path: "fixtures/conformance.json" }));
    } else if (hasProjectCase) {
      const missing = REQUIRED_PROJECT_CLAIMS.filter((field) => !claims.fields.includes(field));
      if (missing.length > 0) {
        findings.push(error("T1.claim-contract", `resourceToken.claims.fields omits ${missing.join(", ")}, which project-scoped claims require`, { path: "fixtures/conformance.json" }));
      }
    }
  } else if (hasProjectCase) {
    findings.push(error("T1.claim-contract", "project-scoped resourceToken cases do not list the claim-contract fields", { path: "fixtures/conformance.json" }));
  }
  return findings;
}
function brokerPayload(case_, token) {
  const broker = case_.broker;
  if (broker.ok === false || broker.code !== void 0) {
    const code = broker.code ?? "PERMISSION_DENIED";
    return { ok: false, code, what: "the recorded host refused the resource token", next: "Ask the host owner or operator to allow this resource and project membership." };
  }
  const request = case_.request;
  const project = broker.project === null ? void 0 : broker.project ?? request.project;
  return {
    accessToken: token,
    expiresAt: broker.expiresAt ?? 1800000600,
    ...project === void 0 ? {} : { project },
    ...broker.projectRole === void 0 ? {} : { projectRole: broker.projectRole }
  };
}
function sameOutcome(left, right) {
  if (left.ok !== right.ok) return false;
  if (left.ok && right.ok) {
    return left.value.project === right.value.project && left.value.projectRole === right.value.projectRole && left.value.expiresAt === right.value.expiresAt;
  }
  if (!left.ok && !right.ok) return left.code === right.code;
  return false;
}
async function replayCase(manifest, case_, index, transport) {
  const request = case_.request;
  const token = `conformance_token_${index}`;
  const label = case_.label ?? `case ${index + 1}`;
  const tokenOptions = {
    manifest,
    env: {},
    account: request.account,
    sessionID: request.sessionID,
    project: request.project,
    staticToken: "standalone_wider_token"
  };
  if (transport === "sealed") {
    const store = globalThis;
    const previous = store[Symbol.for(DEFAULT_RESOURCE_TOKEN_SYMBOL)];
    const broker = case_.broker;
    store[Symbol.for(DEFAULT_RESOURCE_TOKEN_SYMBOL)] = {
      async resourceToken() {
        if (broker.status !== void 0) throw Object.assign(new Error("host refused"), { status: broker.status });
        return brokerPayload(case_, token);
      }
    };
    try {
      return { result: await resourceToken(request.audience, tokenOptions) };
    } finally {
      if (previous === void 0) delete store[Symbol.for(DEFAULT_RESOURCE_TOKEN_SYMBOL)];
      else store[Symbol.for(DEFAULT_RESOURCE_TOKEN_SYMBOL)] = previous;
    }
  }
  let capturedBody;
  let capturedProjectHeader = null;
  const fetchImpl = (async (_url, init) => {
    const headers = new Headers(init?.headers);
    capturedProjectHeader = headers.get("x-opencode-project");
    capturedBody = typeof init?.body === "string" ? JSON.parse(init.body) : void 0;
    const broker = case_.broker;
    if (broker.status !== void 0) return new Response(JSON.stringify({ error: "host refused" }), { status: broker.status, headers: { "content-type": "application/json" } });
    if (broker.ok === false || broker.code !== void 0) {
      return new Response(JSON.stringify({ error: "host refused" }), { status: statusForCode(broker.code ?? "PERMISSION_DENIED"), headers: { "content-type": "application/json" } });
    }
    const payload = brokerPayload(case_, token);
    if (transport === "sse") {
      return new Response(`event: token
data: ${JSON.stringify(payload)}

data: [DONE]

`, { status: 200, headers: { "content-type": "text/event-stream" } });
    }
    return new Response(JSON.stringify(payload), { status: 200, headers: { "content-type": "application/json" } });
  });
  const result = await resourceToken(request.audience, {
    ...tokenOptions,
    endpoint: "http://host.test/v1/auth/resource-tokens",
    fetch: fetchImpl
  });
  if (plain7(capturedBody)) {
    const allowed = ["audience", "account", "sessionID", "project"];
    const keys = Object.keys(capturedBody);
    const unexpected = keys.filter((key) => !allowed.includes(key));
    if (unexpected.length > 0) {
      return { result, finding: error("T1.resource-token-project", `${label} HTTP ${transport} request carries unknown fields: ${unexpected.join(", ")}`, { path: "fixtures/conformance.json" }) };
    }
    if (capturedBody["project"] !== request.project) {
      return { result, finding: error("T1.resource-token-project", `${label} HTTP ${transport} request project ${JSON.stringify(capturedBody["project"])} does not match the requested ${JSON.stringify(request.project)}`, { path: "fixtures/conformance.json" }) };
    }
  }
  if (request.project !== void 0 && capturedProjectHeader !== request.project) {
    return { result, finding: error("T1.resource-token-project", `${label} HTTP ${transport} request header x-opencode-project is ${JSON.stringify(capturedProjectHeader)}, not ${JSON.stringify(request.project)}`, { path: "fixtures/conformance.json" }) };
  }
  return { result };
}
async function resourceTokenFindings(manifest, recorded, options = {}) {
  const findings = [];
  const cases = recorded?.cases ?? [];
  const hasProjectCase = cases.some((entry) => entry.request.project !== void 0);
  findings.push(...claimFindings(recorded, hasProjectCase));
  if (recorded === void 0 || cases.length === 0) {
    if (manifest.audiences !== void 0 && manifest.audiences.length > 0) {
      findings.push(
        options.record === true ? warning("resourceToken.recorded", `${manifest.plugin.name} declares audiences and records no project-scoped resourceToken case`, { path: "fixtures/conformance.json" }) : error("resourceToken.recorded", `${manifest.plugin.name} declares audiences and records no project-scoped resourceToken case`, {
          path: "fixtures/conformance.json",
          fix: "Record bound-project success and unbound/unknown/unauthorised refusal cases, with claim-contract metadata."
        })
      );
    }
    return findings;
  }
  let success = false;
  let refusal = false;
  for (const [index, case_] of cases.entries()) {
    const label = case_.label ?? `case ${index + 1}`;
    if (case_.expect.ok) success = true;
    else refusal = true;
    const outcomes = [];
    for (const transport of ["sealed", "json", "sse"]) {
      const { result, finding: finding2 } = await replayCase(manifest, case_, index, transport);
      if (finding2 !== void 0) findings.push(finding2);
      outcomes.push(result);
      const ok = result.ok;
      if (ok !== case_.expect.ok) {
        findings.push(
          error("T1.resource-token-project", `${label} over ${transport} answered ${ok ? "a token" : result.code}, and the recording expects ${case_.expect.ok ? "a token" : String(case_.expect.code ?? "a refusal")}`, {
            path: "fixtures/conformance.json",
            fix: "Fix the host broker answer, project validation or refusal mapping so the recorded outcome holds on every transport."
          })
        );
        continue;
      }
      if (!result.ok) {
        if (case_.expect.code !== void 0 && result.code !== case_.expect.code) {
          findings.push(error("T1.resource-token-project", `${label} over ${transport} refused with ${result.code}, not the recorded ${case_.expect.code}`, { path: "fixtures/conformance.json" }));
        }
        if (result.message.includes("standalone_wider_token")) {
          findings.push(error("T1.resource-token-project", `${label} over ${transport} leaked the standalone fallback token in a refusal`, { path: "fixtures/conformance.json" }));
        }
        continue;
      }
      if (result.value.accessToken === "standalone_wider_token") {
        findings.push(error("T1.resource-token-project", `${label} over ${transport} fell back to the standalone wider token`, { path: "fixtures/conformance.json" }));
      }
      if (case_.request.project !== void 0) {
        if (result.value.project !== (case_.expect.project ?? case_.request.project)) {
          findings.push(error("T1.resource-token-project", `${label} over ${transport} returned project ${JSON.stringify(result.value.project)}, not the requested ${JSON.stringify(case_.request.project)}`, { path: "fixtures/conformance.json" }));
        }
        if (case_.expect.projectRole !== void 0 && result.value.projectRole !== case_.expect.projectRole) {
          findings.push(error("T1.resource-token-project", `${label} over ${transport} returned project role ${JSON.stringify(result.value.projectRole)}, not ${JSON.stringify(case_.expect.projectRole)}`, { path: "fixtures/conformance.json" }));
        }
      }
    }
    const [sealed, json, sse] = outcomes;
    if (sealed !== void 0 && json !== void 0 && !sameOutcome(sealed, json)) {
      findings.push(error("T1.resource-token-project", `${label} gives different outcomes over the sealed bridge and HTTP JSON`, { path: "fixtures/conformance.json" }));
    }
    if (json !== void 0 && sse !== void 0 && !sameOutcome(json, sse)) {
      findings.push(error("T1.resource-token-project", `${label} gives different outcomes over HTTP JSON and HTTP SSE`, { path: "fixtures/conformance.json" }));
    }
  }
  if (!success) findings.push(error("T1.resource-token-project", "no recorded project-scoped resourceToken case succeeds: a refusal-only recording does not prove project tokens mint", { path: "fixtures/conformance.json" }));
  if (!refusal) findings.push(error("T1.resource-token-project", "no recorded project-scoped resourceToken case proves an unbound, unknown or unauthorised project refusal", { path: "fixtures/conformance.json" }));
  return findings;
}
function serviceResponse(case_, request, ticket) {
  const broker = case_.broker;
  if (broker.ok === false || broker.code !== void 0) {
    return { ok: false, code: broker.code ?? "PERMISSION_DENIED", what: "the recorded host refused the service ticket", next: "Ask the host owner or operator to allow this service address and project membership." };
  }
  const project = broker.project === null ? void 0 : broker.project ?? request.project;
  const service = broker.service ?? request.service;
  const name = broker.agentName ?? request.name;
  const agent = broker.agent ?? request.agent;
  return {
    ticket,
    expiresAt: broker.expiresAt ?? 1800000600,
    service,
    name,
    agent,
    ...project === void 0 ? {} : { project }
  };
}
async function replayServiceCase(manifest, case_, index) {
  const store = globalThis;
  const previous = store[Symbol.for(DEFAULT_SERVICE_BRIDGE_SYMBOL)];
  const calls = [];
  const baseRequest = {
    service: case_.request.service,
    name: case_.request.agentName,
    agent: case_.request.agent,
    ...case_.request.project === void 0 ? {} : { project: case_.request.project },
    ...case_.request.scope === void 0 ? {} : { scope: case_.request.scope }
  };
  const make = (current2) => {
    const broker = case_.broker;
    if (broker.status !== void 0) throw Object.assign(new Error("host refused"), { status: broker.status });
    return serviceResponse(case_, current2, `conformance_ticket_${calls.length}`);
  };
  const bridge = {
    protocol: case_.host?.protocol ?? SERVICE_PROTOCOL,
    capabilities: case_.host?.capabilities ?? [...SERVICE_HOST_CAPABILITIES],
    async serviceTicket(request) {
      calls.push(request);
      return make(request);
    },
    async renew(request) {
      calls.push(request);
      return make(request);
    }
  };
  store[Symbol.for(DEFAULT_SERVICE_BRIDGE_SYMBOL)] = bridge;
  try {
    const first = await serviceTicket(baseRequest, { manifest, env: {} });
    const results = [first];
    if (case_.renew === true) results.push(await serviceTicket({ ...baseRequest, renew: true }, { manifest, env: {} }));
    return { results, calls };
  } finally {
    if (previous === void 0) delete store[Symbol.for(DEFAULT_SERVICE_BRIDGE_SYMBOL)];
    else store[Symbol.for(DEFAULT_SERVICE_BRIDGE_SYMBOL)] = previous;
  }
}
async function serviceDeclarationFindings(manifest, recorded, options = {}) {
  const findings = [];
  const cases = recorded?.cases ?? [];
  if (manifest.service === void 0 && recorded === void 0) return findings;
  if (cases.length === 0) {
    if (manifest.service !== void 0) {
      findings.push(
        options.record === true ? warning("service.recorded", `${manifest.plugin.name} declares service embedding and records no service ticket case`, { path: "fixtures/conformance.json" }) : error("service.recorded", `${manifest.plugin.name} declares service embedding and records no service ticket case`, {
          path: "fixtures/conformance.json",
          fix: "Record ticket, renewal and unsupported-host refusal cases under service.cases."
        })
      );
    }
    return findings;
  }
  if (manifest.service === void 0) {
    findings.push(error("service.declared", "the fixture records service ticket cases and capabilities.service does not declare service embedding", { path: "capabilities.service" }));
  }
  let success = false;
  let refusal = false;
  let renewal = false;
  for (const [index, case_] of cases.entries()) {
    const label = case_.label ?? `case ${index + 1}`;
    if (case_.expect.ok) success = true;
    else refusal = true;
    if (case_.renew === true) renewal = true;
    const { results, calls } = await replayServiceCase(manifest, case_, index);
    const first = results[0];
    if (first.ok !== case_.expect.ok) {
      findings.push(
        error("T1.service-declarations", `${label} answered ${first.ok ? "a ticket" : first.code}, and the recording expects ${case_.expect.ok ? "a ticket" : String(case_.expect.code ?? "a refusal")}`, {
          path: "fixtures/conformance.json",
          fix: "Fix the service declaration, ticket identity checks or host-capability refusal."
        })
      );
      continue;
    }
    if (!first.ok) {
      if (case_.expect.code !== void 0 && first.code !== case_.expect.code) {
        findings.push(error("T1.service-declarations", `${label} refused with ${first.code}, not the recorded ${case_.expect.code}`, { path: "fixtures/conformance.json" }));
      }
      if (!first.message.startsWith(`${first.code}: `) || !first.message.includes("Next step: ")) {
        findings.push(error("T1.service-declarations", `${label} refusal does not keep the contract sentence form`, { path: "fixtures/conformance.json" }));
      }
    } else {
      if (first.value.service !== case_.request.service || first.value.name !== case_.request.agentName || first.value.agent !== case_.request.agent) {
        findings.push(error("T1.service-declarations", `${label} issued a ticket for another stable identity than ${case_.request.service}/${case_.request.agentName}`, { path: "fixtures/conformance.json" }));
      }
      if (case_.request.project !== void 0 && first.value.project !== (case_.expect.project ?? case_.request.project)) {
        findings.push(error("T1.service-declarations", `${label} returned project ${JSON.stringify(first.value.project)}, not the requested ${JSON.stringify(case_.request.project)}`, { path: "fixtures/conformance.json" }));
      }
      if (case_.expect.expiresAt !== void 0 && first.value.expiresAt !== case_.expect.expiresAt) {
        findings.push(error("T1.service-declarations", `${label} returned expiresAt ${JSON.stringify(first.value.expiresAt)}, not ${JSON.stringify(case_.expect.expiresAt)}`, { path: "fixtures/conformance.json" }));
      }
    }
    if (case_.renew === true) {
      const second = results[1];
      if (second === void 0 || !second.ok) {
        findings.push(error("T1.service-declarations", `${label} renewal did not issue a fresh ticket`, { path: "fixtures/conformance.json" }));
      } else if (calls.length < 2) {
        findings.push(error("T1.service-declarations", `${label} renewal did not call the host bridge again`, { path: "fixtures/conformance.json" }));
      } else {
        const [firstCall, secondCall] = calls;
        if (firstCall === void 0 || secondCall === void 0 || firstCall.service !== secondCall.service || firstCall.name !== secondCall.name || firstCall.agent !== secondCall.agent || firstCall.project !== secondCall.project || secondCall.renew !== true) {
          findings.push(error("T1.service-declarations", `${label} renewal changed the stable agent/address identity instead of requesting the same one`, { path: "fixtures/conformance.json" }));
        }
        if (first.ok && second.value.ticket === first.value.ticket) {
          findings.push(error("T1.service-declarations", `${label} renewal returned the same ticket instead of a fresh one`, { path: "fixtures/conformance.json" }));
        }
      }
    }
  }
  if (!success) findings.push(error("T1.service-declarations", "no recorded service ticket case succeeds", { path: "fixtures/conformance.json" }));
  if (!refusal) findings.push(error("T1.service-declarations", "no recorded service ticket case proves a refusal", { path: "fixtures/conformance.json" }));
  if (manifest.service?.capabilities.includes("renewal") === true && !renewal) {
    findings.push(error("T1.service-declarations", "the service declaration includes renewal and no recorded case proves automatic renewal", { path: "fixtures/conformance.json" }));
  }
  if ((manifest.service?.requires ?? []).length > 0 && !cases.some((case_) => case_.expect.code === "HOST_UNTESTED")) {
    findings.push(error("T1.service-declarations", "the service declaration requires host capabilities and no recorded case proves HOST_UNTESTED when the host lacks one", { path: "fixtures/conformance.json" }));
  }
  return findings;
}

// src/internal/events-conformance.ts
function pageSourceName(source) {
  const named = source.input?.["source"];
  return typeof named === "string" ? named : source.id;
}
var plain8 = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
var codesOf = (expect) => {
  if (typeof expect === "string" && !["page", "empty", "expired"].includes(expect)) return expect;
  if (plain8(expect) && typeof expect["refuses"] === "string") return expect["refuses"].split(":", 1)[0] ?? void 0;
  return void 0;
};
function refusalFindings2(item, where) {
  const findings = [];
  const message = item.refuses;
  if (typeof message !== "string") return findings;
  const code = codesOf(item.expect) ?? (item.expect === "expired" ? "CURSOR_EXPIRED" : void 0);
  if (code !== void 0 && !message.startsWith(`${code}: `)) findings.push(error("pages.refusal", `${where} refuses with "${message.slice(0, 120)}", and its case expects ${code}`, { path: "fixtures/conformance.json" }));
  if (!message.includes("Next step: ")) findings.push(error("pages.refusal", `${where}'s refusal has no "Next step: ", and every failure reads CODE: What happened. Next step: What to do.`, { path: "fixtures/conformance.json" }));
  return findings;
}
function eventsFindings(options) {
  const { plugin, source, recorded } = options;
  const cases = recorded.cases ?? [];
  const service = source.identityService;
  const findings = [];
  if (cases.length === 0) {
    findings.push(
      options.record === true ? warning("pages.recorded", `${source.id} has no recorded page, and the fixture is being recorded`, { path: "fixtures/conformance.json" }) : error("pages.recorded", `${source.id} records no page, so nothing shows what its read answers`, {
        path: "fixtures/conformance.json",
        fix: "Record at least one page from a real account with plugin-kit record."
      })
    );
    if (options.record !== true && service !== void 0) findings.push(...missingServiceFindings(source));
    return findings;
  }
  const hashes = /* @__PURE__ */ new Map();
  let sawThumbnail = false;
  let sawService = false;
  const invalidSubjects = [];
  for (const [index, item] of cases.entries()) {
    const where = `events_list(${item.name ?? `case ${index + 1}`})`;
    const refusal = codesOf(item.expect);
    findings.push(...refusalFindings2(item, where));
    if (item.answer === void 0) {
      if (refusal === void 0 && item.expect !== "expired") findings.push(error("pages.answer", `${where} records no answer and no refusal code`, { path: "fixtures/conformance.json" }));
      if (item.expect === "expired" && item.refuses === void 0) findings.push(error("pages.answer", `${where} is an expired-cursor case with neither a gap nor a CURSOR_EXPIRED refusal`, { path: "fixtures/conformance.json" }));
      continue;
    }
    const answer = item.answer;
    if (service !== void 0) {
      for (const problem of declaredSubjectProblems(answer, service)) invalidSubjects.push(`${where}: ${problem}`);
    }
    if (refusal !== void 0) {
      findings.push(error("pages.answer", `${where} expects the refusal ${refusal} and records an answer`, { path: "fixtures/conformance.json" }));
      continue;
    }
    const input = item.input ?? {};
    const asked = input["thumbnails"] === true;
    if (asked && source.thumbnails !== true) {
      findings.push(error("pages.thumbnail", `${where} asks for thumbnails, and ${source.id} does not declare thumbnails`, { path: `capabilities.sources.${source.id}.thumbnails`, fix: "Declare thumbnails: true and urlHosts, or stop asking." }));
    }
    if (!asked && source.thumbnails === true) {
      for (const event of eventsOf(answer)) {
        if (event["thumbnail"] !== void 0) findings.push(error("pages.thumbnail", `${where} answers a thumbnail although the read did not ask for one`, { path: "fixtures/conformance.json" }));
      }
    }
    const account = plain8(answer) && typeof answer["account"] === "string" ? answer["account"] : "default";
    const limit = typeof input["limit"] === "number" && Number.isInteger(input["limit"]) ? input["limit"] : PAGE.max;
    const accepted = acceptAnswer(source, account, answer, { limit, ...asked ? { thumbnails: true } : {} });
    if (!accepted.ok) {
      findings.push(error("pages.shape", `${where}: ${accepted.failure.message}`, { path: "fixtures/conformance.json", fix: "Fix the page the method answers, then record it again." }));
      continue;
    }
    if (!plain8(answer)) continue;
    const page = answer;
    if (service !== void 0 && page.events.some((event) => carriesProviderSubject(event, service))) sawService = true;
    const requestedAccount = typeof input["account"] === "string" ? input["account"] : void 0;
    if (requestedAccount !== void 0 && page.account !== requestedAccount) findings.push(error("pages.account", `${where} was read for ${requestedAccount} and names ${page.account}`, { path: "fixtures/conformance.json" }));
    if (page.plugin !== void 0 && page.plugin !== plugin) findings.push(error("pages.plugin", `${where} names the plugin ${page.plugin}, not ${plugin}`, { path: "fixtures/conformance.json" }));
    if (typeof source.input?.["source"] === "string" && page.source !== pageSourceName(source)) {
      findings.push(error("pages.source", `${where} names the source ${page.source}, not ${pageSourceName(source)}`, { path: `capabilities.sources.${source.id}.input` }));
    }
    if (item.expect === "empty" && page.events.length > 0) findings.push(error("pages.answer", `${where} expects an empty page and lists ${page.events.length} events`, { path: "fixtures/conformance.json" }));
    if (item.expect === "expired" && page.gap?.reason !== "expired") findings.push(error("pages.gap", `${where} expects an expired cursor and answers no gap.reason "expired"`, { path: "fixtures/conformance.json" }));
    if (page.gap !== void 0) findings.push(...gapFindings(source, item, page, cases));
    if (Array.isArray(page.failed) && page.failed.length > 0) {
      const held = typeof input["cursor"] === "string" ? input["cursor"] : "";
      if (page.cursor !== held) findings.push(error("pages.cursor", `${where} carries failed[] and answers another cursor than the one it was read with`, { path: "fixtures/conformance.json", fix: "A failed entry holds the consumer's cursor back." }));
    }
    if (Array.isArray(page.refused)) {
      for (const [at2, entry] of page.refused.entries()) {
        if (plain8(entry) && !REFUSAL_REASONS.includes(entry["reason"])) findings.push(error("pages.refused", `${where} refused[${at2}] names no reason of ${REFUSAL_REASONS.join(", ")}`, { path: "fixtures/conformance.json" }));
      }
    }
    findings.push(...removalProblems(page).map((problem) => error("pages.removals", `${where}: ${problem}`, { path: "fixtures/conformance.json" })));
    if (source.cost.class !== "free" && page.cost === void 0) {
      findings.push(error("pages.cost", `${where} carries no cost, and ${source.id} is a paid (${source.cost.class}) source`, { path: "fixtures/conformance.json" }));
    }
    for (const [at2, event] of page.events.entries()) {
      if (typeof event.kind === "string" && !isEventKindIn(event.kind, sourceNamespace(source.id))) {
        findings.push(error("pages.kinds", `${where} events[${at2}] is a ${event.kind}, outside the namespace ${sourceNamespace(source.id)}`, { path: `capabilities.sources.${source.id}.reads` }));
      }
      const kinds = secretKinds([event.title, event.text].filter(Boolean).join("\n"));
      if (kinds.length > 0) findings.push(error("pages.secrets", `${where} events[${at2}] holds a secret (${kinds.join(", ")}): it belongs in refused[] with reason "secret"`, { path: "fixtures/conformance.json" }));
      const before = hashes.get(`${event.account}\0${event.external_id}`);
      if (before !== void 0 && before !== event.hash) findings.push(error("pages.hash", `${where} lists ${event.external_id} with another hash than an earlier page`, { path: "fixtures/conformance.json" }));
      else hashes.set(`${event.account}\0${event.external_id}`, event.hash);
      if (event.thumbnail !== void 0) {
        sawThumbnail = true;
        findings.push(...thumbnailFindings(where, event, source));
      }
    }
  }
  if (source.thumbnails === true && !sawThumbnail) {
    findings.push(warning("pages.thumbnail", `${source.id} declares thumbnails, and no recorded page carries one`, { path: "fixtures/conformance.json", fix: "Record one page with thumbnails: true, or stop declaring them." }));
  }
  findings.push(...serviceFindings(source, service, sawService, invalidSubjects));
  return findings;
}
function serviceFindings(source, service, sawService, invalidSubjects) {
  if (service === void 0) return [];
  const invalid2 = invalidServiceFindings(source, service, invalidSubjects);
  if (invalid2.length > 0) return invalid2;
  if (!sawService) {
    return [
      error("sources.service", `${source.id} declares the identity service ${service}, and no accepted page carries a valid ${service}: provider subject`, {
        path: `capabilities.sources.${source.id}.identityService`,
        fix: `Record a page whose actors carry a valid ${service}: provider subject, or remove the declaration so the source stays address-only.`
      })
    ];
  }
  return [];
}
function invalidServiceFindings(source, service, invalidSubjects) {
  const invalid2 = [...new Set(invalidSubjects)];
  if (invalid2.length === 0) return [];
  const sample = invalid2.slice(0, 3).join("; ");
  const more = invalid2.length > 3 ? ` and ${invalid2.length - 3} more` : "";
  return [
    error("sources.service", `${source.id} declares the identity service ${service} and records an invalid ${service}: subject: ${sample}${more}`, {
      path: `capabilities.sources.${source.id}.identityService`,
      fix: `Record genuine ${service}: provider subjects and keep address observations in their address scheme, or remove the declaration so the source stays address-only.`
    })
  ];
}
function missingServiceFindings(source) {
  if (source.kind !== "events" || source.identityService === void 0) return [];
  return serviceFindings(source, source.identityService, false, []);
}
var ADDRESS_SUBJECT = /^(?:mailto|email|tel|domain|http|https):/i;
var EMAIL_SUBJECT = /^[^@\s]+@[^@\s]+$/;
var ADDRESS_BASIS = /e-?mail|mail/i;
function providerSubject(id, scheme) {
  if (typeof id !== "string" || !id.startsWith(`${scheme}:`)) return void 0;
  return id.slice(scheme.length + 1);
}
function subjectProblem(subject, basis) {
  if (subject.length === 0) return "has an empty provider subject";
  if (/[\s\u0000-\u001f\u007f]/.test(subject)) return "has a malformed provider subject";
  if (ADDRESS_SUBJECT.test(subject) || EMAIL_SUBJECT.test(subject)) return "is an address mislabelled as a provider subject";
  if (basis !== void 0 && (typeof basis !== "string" || ADDRESS_BASIS.test(basis))) return "claims an email basis in the declared provider scheme";
  return void 0;
}
function declaredSubjectProblems(answer, service) {
  const problems = [];
  const inspect = (id, basis, where) => {
    const subject = providerSubject(id, service);
    if (subject === void 0) return;
    const problem = subjectProblem(subject, basis);
    if (problem !== void 0) problems.push(`${where} ${problem}`);
  };
  for (const [eventIndex, event] of eventsOf(answer).entries()) {
    const actors = Array.isArray(event["actors"]) ? event["actors"].filter(plain8) : [];
    for (const [actorIndex, actor] of actors.entries()) {
      inspect(actor["id"], void 0, `events[${eventIndex}].actors[${actorIndex}].id`);
      const identities = Array.isArray(actor["identities"]) ? actor["identities"].filter(plain8) : [];
      for (const [identityIndex, identity] of identities.entries()) {
        inspect(identity["id"], identity["basis"], `events[${eventIndex}].actors[${actorIndex}].identities[${identityIndex}].id`);
      }
    }
  }
  return problems;
}
function carriesProviderSubject(event, scheme) {
  return event.actors.some((actor) => {
    const own = providerSubject(actor.id, scheme);
    if (own !== void 0 && subjectProblem(own) === void 0) return true;
    return (actor.identities ?? []).some((identity) => {
      const subject = providerSubject(identity.id, scheme);
      return subject !== void 0 && subjectProblem(subject, identity.basis) === void 0;
    });
  });
}
function gapFindings(source, item, page, cases) {
  const findings = [];
  if (page.gap !== void 0 && !GAP_REASONS.includes(page.gap.reason)) {
    findings.push(error("pages.gap", `events_list(${item.name ?? "a case"}) carries a gap reason outside ${GAP_REASONS.join(", ")}`, { path: "fixtures/conformance.json" }));
  }
  if (page.gap === void 0 || page.more !== true) return findings;
  const next = cases.find((entry) => plain8(entry.input) && entry.input["cursor"] === page.cursor);
  if (next === void 0) {
    findings.push(warning("pages.gap", `events_list(${item.name ?? "a case"}) carries a gap and more: true, and the page its cursor names is not recorded, so the gap is not shown answered once`, { path: "fixtures/conformance.json" }));
    return findings;
  }
  if (plain8(next.answer) && next.answer["gap"] !== void 0) findings.push(error("pages.gap", `events_list(${item.name ?? "a case"}) answers a gap, and the page its cursor names answers another`, { path: "fixtures/conformance.json", fix: "A consumer counts one resync per gap." }));
  return findings;
}
function thumbnailFindings(where, event, source) {
  const findings = [];
  for (const problem of thumbnailUrlProblems(event.thumbnail, source.urlHosts ?? [])) {
    findings.push(error("pages.thumbnail", `${where} ${event.external_id}'s thumbnail ${problem}`, { path: "fixtures/conformance.json" }));
  }
  if (typeof event.thumbnail === "string") {
    const unsafe = thumbnailHostProblem(event.thumbnail);
    if (unsafe !== null) findings.push(error("pages.thumbnail", `${where} ${event.external_id}'s thumbnail host ${unsafe}: a thumbnail is displayed only from a site the source can claim`, { path: "fixtures/conformance.json" }));
  }
  const { hash, ...rest } = event;
  if (eventHash({ ...rest, thumbnail: "https://example.invalid/another.png" }) !== hash) {
    findings.push(error("pages.thumbnail", `${where} ${event.external_id}'s hash changes with its thumbnail: a thumbnail is outside the hash`, { path: "fixtures/conformance.json" }));
  }
  return findings;
}
var eventsOf = (answer) => plain8(answer) && Array.isArray(answer["events"]) ? answer["events"].filter(plain8) : [];
function probeFindings(source, answer, account) {
  if (!plain8(answer)) return [error("probe.shape", `probe(${source.id}) records no answer`, { path: "fixtures/conformance.json" })];
  const findings = [];
  const keys = ["source", "account", "owner", "scopes", "cost", "trust"];
  for (const key of Object.keys(answer)) if (!keys.includes(key)) findings.push(error("probe.shape", `probe(${source.id}) carries ${key}: a probe reads the account, never content`, { path: "fixtures/conformance.json" }));
  if (answer["source"] !== void 0 && typeof source.input?.["source"] === "string" && answer["source"] !== pageSourceName(source)) findings.push(error("probe.shape", `probe(${source.id}) names the source ${String(answer["source"])}, not ${pageSourceName(source)}`, { path: "fixtures/conformance.json" }));
  if (typeof answer["account"] !== "string" || answer["account"].length === 0) findings.push(error("probe.shape", `probe(${source.id}) names no account`, { path: "fixtures/conformance.json" }));
  else if (account !== void 0 && answer["account"] !== account) findings.push(error("probe.shape", `probe(${source.id}) names ${answer["account"]}, not the account it was asked about`, { path: "fixtures/conformance.json" }));
  findings.push(...ownerProblems(answer["owner"], `probe(${source.id}).owner`).map((problem) => error("probe.shape", problem, { path: "fixtures/conformance.json" })));
  if (plain8(answer["owner"]) && typeof answer["owner"]["id"] === "string" && !/^[a-z][a-z0-9+.-]*:/.test(answer["owner"]["id"])) {
    findings.push(error("probe.shape", `probe(${source.id}).owner.id must be scheme-qualified, such as mailto:someone@example.com or slack:U0123`, { path: "fixtures/conformance.json" }));
  }
  if (answer["owner"] === null) findings.push(error("probe.shape", `probe(${source.id}) answers owner: null: an account that is not signed in refuses with NEEDS_SIGN_IN`, { path: "fixtures/conformance.json" }));
  if (answer["trust"] !== "untrusted") findings.push(error("probe.shape", `probe(${source.id}).trust must be "untrusted"`, { path: "fixtures/conformance.json" }));
  return findings;
}
function detailFindings(source, recorded, account) {
  const findings = [];
  for (const item of recorded) {
    if (source.kind === "events" && source.identityService !== void 0 && item.answer !== void 0) {
      const invalid2 = declaredSubjectProblems(item.answer, source.identityService).map((problem) => `details(${item.id}): ${problem}`);
      findings.push(...invalidServiceFindings(source, source.identityService, invalid2));
    }
    const detail = source.details?.find((entry) => entry.id === item.id);
    if (detail === void 0) {
      findings.push(error("details.declared", `the fixture records the detail ${item.id}, which ${source.id} does not declare`, { path: "fixtures/conformance.json" }));
      continue;
    }
    const expected = codesOf(item.expect);
    if (item.refuses !== void 0) {
      const code = expected ?? "PERMISSION_DENIED";
      if (!item.refuses.startsWith(`${code}: `)) findings.push(error("details.refusal", `details(${item.id}) refuses with "${item.refuses.slice(0, 120)}", and its case expects ${code}`, { path: "fixtures/conformance.json" }));
      if (!item.refuses.includes("Next step: ")) findings.push(error("details.refusal", `details(${item.id})'s refusal has no "Next step: "`, { path: "fixtures/conformance.json" }));
    }
    if (item.answer === void 0) {
      if (expected === void 0) findings.push(error("details.answer", `details(${item.id}) records no answer and no refusal code`, { path: "fixtures/conformance.json" }));
      else if (item.refuses === void 0) findings.push(error("details.answer", `details(${item.id}) expects the refusal ${expected} and records no message`, { path: "fixtures/conformance.json" }));
      continue;
    }
    if (expected !== void 0) {
      findings.push(error("details.answer", `details(${item.id}) expects the refusal ${expected} and records an answer`, { path: "fixtures/conformance.json" }));
      continue;
    }
    findings.push(...detailInputFindings(detail, item));
    const answerAccount = plain8(item.answer) && typeof item.answer["account"] === "string" ? item.answer["account"] : account;
    const accepted = acceptAnswer(source, answerAccount, item.answer);
    if (!accepted.ok) findings.push(error("details.shape", `details(${item.id}): ${accepted.failure.message}`, { path: "fixtures/conformance.json" }));
  }
  return findings;
}
function detailInputFindings(detail, item) {
  const findings = [];
  const event = item.event ?? {};
  for (const field of Object.keys(event)) {
    if (detail.from.includes(field)) continue;
    findings.push(error("details.input", `details(${detail.id}) records the event field ${field}, which its from does not name`, { path: "fixtures/conformance.json" }));
  }
  if (event["title"] !== void 0 || event["text"] !== void 0) findings.push(error("details.input", `details(${detail.id}) records an event's title or text, and a detail's input comes only from identifiers`, { path: "fixtures/conformance.json" }));
  for (const field of detail.from) {
    if (event[field] === void 0) findings.push(error("details.input", `details(${detail.id}) records no ${field}, and the declared input needs it`, { path: "fixtures/conformance.json" }));
  }
  return findings;
}
function suggestFindings(source, answer) {
  const where = `scope.suggest(${source.scope?.suggest?.method ?? "none"})`;
  if (!plain8(answer)) return [error("suggest.answer", `${where} records no answer`, { path: "fixtures/conformance.json" })];
  const options = answer["options"];
  if (!Array.isArray(options)) return [error("suggest.answer", `${where} options must be a list, empty when there is nothing to offer`, { path: "fixtures/conformance.json" })];
  const findings = [];
  if (options.length > 64) findings.push(error("suggest.answer", `${where} offers ${options.length} options, over 64`, { path: "fixtures/conformance.json" }));
  const ids = /* @__PURE__ */ new Set();
  for (const [index, option] of options.entries()) {
    if (!plain8(option) || typeof option["id"] !== "string" || option["id"].length === 0 || option["id"].length > 200) {
      findings.push(error("suggest.answer", `${where} options[${index}] must be { id, label? }`, { path: "fixtures/conformance.json" }));
      continue;
    }
    if (ids.has(option["id"])) findings.push(error("suggest.answer", `${where} offers ${option["id"]} twice`, { path: "fixtures/conformance.json" }));
    ids.add(option["id"]);
    if (option["label"] !== void 0 && (typeof option["label"] !== "string" || option["label"].length > 200)) findings.push(error("suggest.answer", `${where} options[${index}].label must be at most 200 characters`, { path: "fixtures/conformance.json" }));
  }
  return findings;
}
function snapshotFindings(source, answer, account) {
  const findings = [];
  const accepted = acceptAnswer(source, account, answer);
  if (!accepted.ok) findings.push(error("snapshot.shape", `snapshot(${source.id}): ${accepted.failure.message}`, { path: "fixtures/conformance.json" }));
  if (plain8(answer)) {
    if (typeof answer["asOf"] !== "string" || !Number.isFinite(Date.parse(answer["asOf"]))) findings.push(error("snapshot.shape", `snapshot(${source.id}) has no asOf time`, { path: "fixtures/conformance.json" }));
    const checked = checkOutput(source.output, answer["data"], source.outputSchema);
    if (!checked.ok) findings.push(...checked.problems.map((problem) => error("snapshot.shape", `snapshot(${source.id}) data: ${problem}`, { path: "fixtures/conformance.json" })));
  }
  if (source.maxBytes !== void 0 && answer !== void 0) {
    const bytes = Buffer.byteLength(JSON.stringify(answer));
    if (bytes > maxBytesOf(source)) findings.push(error("snapshot.shape", `snapshot(${source.id}) is ${bytes} bytes, over its maxBytes of ${maxBytesOf(source)}`, { path: "fixtures/conformance.json" }));
  }
  return findings;
}

// src/conformance.ts
async function t0(pluginDir) {
  const directory = resolve4(pluginDir);
  const installed = readInstalledManifest(directory);
  if (!installed.ok) return installed.problems.map((problem) => error("T0.manifest", problem, { path: "package.json", fix: "Fix capabilities in package.json, then run T0 again." }));
  const namespace = readFixture(directory).fixture?.namespace;
  return staticFindings(directory, installed.value.manifest, { ...namespace === void 0 ? {} : { namespace } });
}
async function t1(pluginDir, host, options = {}) {
  const directory = resolve4(pluginDir);
  const installed = readInstalledManifest(directory);
  if (!installed.ok) return installed.problems.map((problem) => error("T1.manifest", problem, { path: "package.json", fix: "Fix capabilities in package.json, then run T1 again." }));
  const read = readFixture(directory).fixture;
  const effectiveEntry = options.entry ?? detectLazyDistEntry(directory);
  const lazyFindings = effectiveEntry !== void 0 && isLazyIndexFile(directory) && resolve4(directory, effectiveEntry) !== resolve4(directory, "dist", "index.js") ? await lazyStubFindings(directory, effectiveEntry) : [];
  return [
    ...lazyFindings,
    ...await hostFindings(directory, installed.value.manifest, host, {
      ...read?.accounts?.aliases === void 0 ? {} : { accounts: read.accounts.aliases },
      ...read?.accounts?.real === true ? { realAccounts: true } : {},
      ...typeof read?.accounts?.required?.method === "string" ? { accountMethod: read.accounts.required.method } : {},
      ...read?.accounts?.cursors?.[0] === void 0 ? {} : { accountCursor: read.accounts.cursors[0] },
      ...read?.rpc?.inputs === void 0 ? {} : { inputs: read.rpc.inputs },
      ...read?.principals === void 0 ? {} : { principals: read.principals },
      ...options.fixture === void 0 ? {} : { fixture: options.fixture },
      ...effectiveEntry === void 0 ? {} : { entry: effectiveEntry }
    }),
    ...await resourceTokenFindings(installed.value.manifest, read?.resourceToken, {}),
    ...await serviceDeclarationFindings(installed.value.manifest, read?.service, {})
  ];
}
async function runConformance(pluginDir, options = {}) {
  const directory = resolve4(pluginDir);
  const installed = readInstalledManifest(directory);
  if (!installed.ok) {
    return { ok: false, findings: installed.problems.map((problem) => error("manifest.invalid", problem, { path: "package.json", fix: "Fix capabilities in package.json." })) };
  }
  const { manifest, package: packageName, version: version2 } = installed.value;
  const findings = [];
  const unproven = [];
  const checks = /* @__PURE__ */ new Set();
  const record = options.record === true;
  findings.push(...declarationFindings(installed.value));
  findings.push(...optionsFindings(manifest));
  const read = readFixture(directory);
  const fixture = read.fixture;
  if (read.problem !== void 0) {
    findings.push(error("fixture.read", read.problem, { path: "fixtures/conformance.json", fix: "Fix the JSON, then run conformance again." }));
  } else if (fixture?.plugin !== void 0 && fixture.plugin !== packageName) {
    findings.push(error("fixture.plugin", `the fixture was recorded for ${fixture.plugin}, not ${packageName}`, { path: "fixtures/conformance.json" }));
  }
  const aliases = fixture?.accounts?.aliases ?? [];
  const account = aliases[0] ?? "default";
  for (const source of manifest.sources) {
    const recorded = fixture?.sources?.[source.id];
    if (recorded === void 0) {
      findings.push(
        record ? warning("sources.recorded", `${source.id} records no answer yet`, { path: "fixtures/conformance.json" }) : error("sources.recorded", `${source.id} records no answer, so nothing shows what its read returns`, {
          path: "fixtures/conformance.json",
          fix: "Record it with plugin-kit record."
        })
      );
      if (!record) findings.push(...missingServiceFindings(source));
      continue;
    }
    if (source.kind === "events") {
      findings.push(...eventsFindings({ plugin: packageName, source, recorded, record }));
      if (recorded.details !== void 0 && recorded.details.length > 0) {
        findings.push(...detailFindings(source, recorded.details, account));
      } else if (source.details !== void 0 && source.details.length > 0) {
        findings.push(record ? warning("details.recorded", `${source.id} declares detail reads and records none`, { path: "fixtures/conformance.json" }) : error("details.recorded", `${source.id} declares detail reads and records none`, { path: "fixtures/conformance.json", fix: "Record one read inside the scope, and one outside it." }));
      }
      if (source.scope?.suggest !== void 0) {
        if (recorded.suggest?.answer === void 0) {
          findings.push(record ? warning("suggest.recorded", `${source.id} declares a suggest read and records no answer`, { path: "fixtures/conformance.json" }) : error("suggest.recorded", `${source.id} declares a suggest read and records no answer`, { path: "fixtures/conformance.json" }));
        } else {
          findings.push(...suggestFindings(source, recorded.suggest.answer));
        }
      }
    } else {
      if (recorded.snapshot?.answer === void 0) {
        findings.push(record ? warning("snapshot.recorded", `${source.id} records no snapshot answer`, { path: "fixtures/conformance.json" }) : error("snapshot.recorded", `${source.id} records no snapshot answer`, { path: "fixtures/conformance.json", fix: "Record one snapshot with plugin-kit record." }));
      } else {
        findings.push(...snapshotFindings(source, recorded.snapshot.answer, account));
      }
    }
    if (recorded.probe?.answer !== void 0) findings.push(...probeFindings(source, recorded.probe.answer, void 0));
  }
  if (manifest.accounts !== void 0) {
    const missing = manifest.sources.filter((source) => fixture?.sources?.[source.id]?.probe?.answer === void 0);
    if (missing.length > 0) {
      findings.push(
        record ? warning("probe.recorded", `${missing.map((source) => source.id).join(", ")} record no probe answer`, { path: "fixtures/conformance.json" }) : error("probe.recorded", `${missing.map((source) => source.id).join(", ")} record no probe answer, and a plugin with accounts declares probe`, {
          path: "fixtures/conformance.json",
          fix: "Record probe for each account alias."
        })
      );
    }
  }
  findings.push(...accountFindings(manifest, fixture?.accounts, { record }));
  findings.push(...refusalFindings(manifest, fixture?.refusals, aliases));
  findings.push(...busFindings(manifest, fixture?.events, { record }));
  if (fixture?.events?.status === void 0) {
    findings.push(record ? warning("status.recorded", `${packageName} records no status answer`, { path: "fixtures/conformance.json" }) : error("status.recorded", `${packageName} records no status answer`, { path: "fixtures/conformance.json", fix: "Record status from one account." }));
  } else {
    findings.push(...statusFindings(manifest, version2, fixture.events.status, aliases));
  }
  findings.push(...actionFindings(manifest, fixture?.actions, { record }));
  findings.push(...await grantFindings(manifest, fixture?.grants, { record }));
  findings.push(...rpcConfirmationFindings(manifest, fixture?.rpc, { record }));
  findings.push(...await resourceTokenFindings(manifest, fixture?.resourceToken, { record }));
  findings.push(...await serviceDeclarationFindings(manifest, fixture?.service, { record }));
  if (fixture?.resourceToken !== void 0) checks.add("T1.claim-contract");
  if (manifest.audiences !== void 0 || fixture?.resourceToken !== void 0) checks.add("T1.resource-token-project");
  if (manifest.service !== void 0 || fixture?.service !== void 0) checks.add("T1.service-declarations");
  const hosts = options.hosts ?? [SUPPORTED_HOST];
  const effectiveEntry = options.entry ?? detectLazyDistEntry(directory);
  if (effectiveEntry !== void 0 && isLazyIndexFile(directory) && resolve4(directory, effectiveEntry) !== resolve4(directory, "dist", "index.js")) {
    findings.push(...await lazyStubFindings(directory, effectiveEntry));
    checks.add("T1.lazy-stub");
  }
  if (hosts.length === 0) {
    findings.push(warning("T1.unchecked", "no host was run, so the doors, permissions and LD-5 were not proven", { fix: 'Pass hosts: ["2.6.7"], or run plugin-kit hosts.' }));
  }
  const identityRefused = findings.some((finding2) => finding2.level === "error" && finding2.id === "sources.service");
  let namespace;
  if (!identityRefused) {
    for (const host of hosts) {
      const inspection = await inspectHost(directory, manifest, host, {
        ...aliases.length === 0 ? {} : { accounts: aliases },
        ...fixture?.accounts?.real === true ? { realAccounts: true } : {},
        ...typeof fixture?.accounts?.required?.method === "string" ? { accountMethod: fixture.accounts.required.method } : {},
        ...fixture?.accounts?.cursors?.[0] === void 0 ? {} : { accountCursor: fixture.accounts.cursors[0] },
        ...fixture?.rpc?.inputs === void 0 ? {} : { inputs: fixture.rpc.inputs },
        ...fixture?.principals === void 0 ? {} : { principals: fixture.principals },
        ...options.fixture === void 0 ? {} : { fixture: options.fixture },
        ...effectiveEntry === void 0 ? {} : { entry: effectiveEntry }
      });
      findings.push(...inspection.findings);
      for (const entry of inspection.unproven ?? []) recordUnproven(unproven, entry);
      for (const check of inspection.checks ?? []) checks.add(check);
      if (namespace === void 0 && inspection.run?.namespace !== void 0) namespace = inspection.run.namespace.description;
    }
    if (hosts.length > 0 && !hosts.includes(UNSUPPORTED_HOST)) {
      findings.push(
        ...await hostFindings(directory, manifest, UNSUPPORTED_HOST, {
          ...aliases.length === 0 ? {} : { accounts: aliases },
          ...options.fixture === void 0 ? {} : { fixture: options.fixture },
          ...effectiveEntry === void 0 ? {} : { entry: effectiveEntry }
        })
      );
    }
  }
  const recordedNamespace = namespace ?? fixture?.namespace;
  findings.unshift(...staticFindings(directory, manifest, { ...recordedNamespace === void 0 ? {} : { namespace: recordedNamespace }, record }));
  return { ok: isOk(findings), unproven, findings, ...checks.size === 0 ? {} : { checks: [...checks] } };
}

export {
  syntheticProviderFixture,
  isTrustedSyntheticFixture,
  waitForActivation,
  createCodeMode,
  connectMcpServer,
  mcpAddress,
  createAutomation,
  automationApi,
  runAutomation,
  TurnLog,
  createHost,
  DOC_FILES,
  renderGeneratedDocs,
  docsFindings,
  t0,
  t1,
  runConformance
};
