"""Offline consistency check. Xcode is still needed to compile the app."""
from pathlib import Path
import re
import xml.etree.ElementTree as ET

root = Path(__file__).resolve().parents[1]
project = root / 'UltraArm.xcodeproj'
pbx = (project / 'project.pbxproj').read_text()
scheme = ET.parse(project / 'xcshareddata/xcschemes/UltraArm.xcscheme')
ids = re.findall(r'^\s*([A-F0-9]{24})(?: /\*.*?\*/)? = \{(?:isa = |\s+isa = )', pbx, re.M)
assert len(ids) == len(set(ids)) and len(ids) >= 25
assert set(re.findall(r'\b[A-F0-9]{24}\b', pbx)) == set(ids)
refs = scheme.findall('.//BuildableReference')
assert len(refs) >= 2
for ref in refs:
    assert ref.get('BuildableName') == 'UltraArm.app'
    assert ref.get('ReferencedContainer') == 'container:UltraArm.xcodeproj'
    assert ref.get('BlueprintIdentifier') + ' /* UltraArm */ = {\n\t\t\tisa = PBXNativeTarget;' in pbx
for folder, pattern, phase in [('App','*.swift','Sources'),('Shared','*.js','Resources')]:
    paths = sorted((root / folder).glob(pattern))
    assert len(paths) == (5 if folder == 'App' else 2)
    body = pbx.split('/* Begin PBX' + phase + 'BuildPhase section */')[1].split('/* End PBX')[0]
    for path in paths:
        assert f'path = {path.name};' in pbx
        assert f'{path.name} in {phase}' in body
        assert path.stat().st_size > 0
assert 'DEVELOPMENT_TEAM' not in pbx
assert pbx.count('IPHONEOS_DEPLOYMENT_TARGET = 17.0;') == 2
assert pbx.count('PRODUCT_BUNDLE_IDENTIFIER = demo.ultraarm.coaching;') == 2
assert pbx.count('MARKETING_VERSION = 0.9.0;') == 2
assert pbx.count('CURRENT_PROJECT_VERSION = 9;') == 2
print(f'PASS  {len(ids)} Xcode objects, shared scheme, five Swift sources, two embedded scripts')

# Static wiring check only. JavaScriptCore tests the actual spoken content.
# Verify touch geometry, control activation and VoiceOver on the Simulator.
views = (root / 'App/Views.swift').read_text()
calendar = views.split('private struct MealHistory: View',1)[1].split('private struct MealRecord: View',1)[0]
for identifier in ('food-previous-week','food-next-week','food-today','food-day-',
                   'food-week-summary','food-row-','food-selected-day','food-meal-'):
    assert f'.accessibilityIdentifier("{identifier}"' in calendar, identifier
strip = calendar.split('private func dateButton(',1)[1].split('private func weekSummary(',1)[0]
assert 'accessibilityLabel(day.spoken)' in strip and 'selected ? .isSelected' in strip
assert 'accessibilityLabel(day.spoken)' in calendar.split('private func weekRows(',1)[1].split('private func dailyLog(',1)[0]
assert 'accessibilityLabel(stamp(meal.date))' in calendar
summary = calendar.split('private func weekSummary(',1)[1].split('private func weekRows(',1)[0]
assert all(item in summary for item in ('week.spoken','calories','grams of protein',
    'accessibilityLabel(spoken)','accessibilityValue(breakdown'))
print("PASS  SwiftUI source wires calendar labels, selected day, timestamps and disclosure state")
