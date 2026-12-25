# Domain docs

本仓采用单一领域。开工先读 [词汇表](../../GLOSSARY.md) 和 [架构决策](../adr/) 中关联的条目，术语要在工单、实现、测试与交接中一致。

输入适配层传入规范化数据。核心决定手势归属和约束，业务由调用者负责。官网通过经过版本验证的公开接口接入。

新词仅在业务含义明确后按[词汇格式](../../.agents/skills/domain-modeling/GLOSSARY-FORMAT.md)补充。难以逆转、容易误读且有真实取舍的决定按[ADR 格式](../../.agents/skills/domain-modeling/ADR-FORMAT.md)顺序编号。发现冲突时列出原决定、后来的明确需求和受影响行为，不擅自改写既有结论。
