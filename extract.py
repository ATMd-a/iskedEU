import sys

file_path = 'frontend-react/src/pages/secretary/SecretaryDashboard.jsx'
with open(file_path, 'r', encoding='utf-8') as f:
    content = f.read()

start_idx = content.find('function CoursesTab({ dept }) {')
if start_idx == -1:
    print('Could not find CoursesTab')
    sys.exit(1)

courses_tab_code = content[start_idx:]

imports = '''import { useState, useEffect, useRef } from "react";
import API from "../../api";
import { Download, Pencil, Trash2, ChevronDown, Search, X, Upload, Plus } from "lucide-react";

'''

courses_tab_full = imports + 'export default ' + courses_tab_code

with open('frontend-react/src/components/secretary/CoursesTab.jsx', 'w', encoding='utf-8') as f:
    f.write(courses_tab_full)

new_content = content[:start_idx]
import_statement = 'import CoursesTab from "../../components/secretary/CoursesTab";\n'
new_content = new_content.replace("import BlocksTab from '../../components/secretary/BlocksTab'", "import BlocksTab from '../../components/secretary/BlocksTab'\n" + import_statement)
new_content = new_content.replace('import BlocksTab from "../../components/secretary/BlocksTab"', 'import BlocksTab from "../../components/secretary/BlocksTab"\n' + import_statement)

with open(file_path, 'w', encoding='utf-8') as f:
    f.write(new_content)

print('Successfully extracted CoursesTab')
