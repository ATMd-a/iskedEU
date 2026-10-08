import re

# Ordered (pattern, tag) rules -- scanned against the subject NAME. Real
# topic signals only, no filler. Applied in order; first match per tag
# wins, duplicates against already-present tags are skipped by the caller.
RULES = [
    (r"\blab\b|\(lab", "laboratory_techniques"),
    (r"calculus|algebra|trigonometry|geometry|differential|integral|discrete math|numerical method|linear algebra", "mathematics"),
    (r"statistic|probability|quantitative|descriptive analytic|predictive analytic", "statistics"),
    (r"research|thesis|methodology|feasibility stud", "research_methods"),
    (r"\blaw\b|legal|ethic|legislation|contract|regulatory|constitution", "law_and_policy"),
    (r"management|administration|leadership|organi[sz]ation", "business_management"),
    (r"marketing|advertising|brand|sales|consumer|retail", "marketing_management"),
    (r"accounting|accountancy|audit|tax|financial|finance|budget|costing", "financial_management"),
    (r"human resource|personnel|recruitment|compensation|labor relation", "human_resource_management"),
    (r"design\b|drafting|graphics|visual comm", "design_theory"),
    (r"chemistry|chemical", "chemistry"),
    (r"physics|mechanics|thermodynamic|dynamics|electromagnet|fluid|vibration|heat transfer", "physics"),
    (r"biology|zoology|botany|genetics|ecology|microbiology|parasitology", "biology"),
    (r"network|routing|switching|cisco", "networking"),
    (r"electronic|circuit|microprocessor|signal", "electronics"),
    (r"programming|software|algorithm|object.?oriented|coding", "software_engineering"),
    (r"database|data warehous|information management", "database"),
    (r"communication|speech|journalism|media|broadcast", "communication"),
    (r"literature|literary", "literature"),
    (r"history|historical", "history"),
    (r"psycholog", "psychology"),
    (r"sociology|social issue|culture|cultural", "sociology"),
    (r"teaching|pedagog|curriculum|instructional", "teaching_methods"),
    (r"health|wellness|nutrition|sanitation|hygiene", "community_health"),
    (r"anatomy|physiology|clinical", "anatomy_physiology"),
    (r"survey|geodesy|geodetic|cartography", "surveying"),
    (r"structural|concrete|steel design|bridge", "structural_engineering"),
    (r"entrepreneur|technopreneur", "entrepreneurship"),
    (r"internship|practicum|on.?job.?training|\bojt\b|apprenticeship", "professional_practice"),
    (r"philosophy|ethics", "philosophy"),
    (r"environment|ecological|sustainab", "ecology"),
    (r"information system|\bict\b|computer literacy", "information_systems"),
    (r"geology|earth science|meteorolog", "geology"),
]


def keyword_tags(name):
    name_l = name.lower()
    found = []
    for pattern, tag in RULES:
        if re.search(pattern, name_l) and tag not in found:
            found.append(tag)
    return found
