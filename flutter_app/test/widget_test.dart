import 'package:flutter_test/flutter_test.dart';

import 'package:cloudguard_mobile/main.dart';

void main() {
  testWidgets('CloudGuardApp renders without throwing', (WidgetTester tester) async {
    await tester.pumpWidget(const CloudGuardApp());
    expect(find.byType(CloudGuardApp), findsOneWidget);
  });
}
