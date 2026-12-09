import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:feasta/features/presentation/widgets/provider_review_card.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  group('ProviderReviewCard', () {
    testWidgets('shows customer review and provider response', (tester) async {
      await tester.pumpWidget(
        _app(
          data: {
            'customerFirstName': 'Gabriel',
            'customerLastName': 'Customer',
            'rating': 5,
            'comment': 'Excellent food and professional service.',
            'createdAt': Timestamp.fromDate(DateTime(2026, 8, 10)),
            'providerReply': 'Thank you for choosing our catering service!',
            'providerReplyAt': Timestamp.fromDate(DateTime(2026, 8, 11)),
          },
        ),
      );

      expect(find.text('Gabriel Customer'), findsOneWidget);

      expect(
        find.text('Excellent food and professional service.'),
        findsOneWidget,
      );

      expect(find.text('Aug 10, 2026'), findsOneWidget);

      expect(find.text('Provider response'), findsOneWidget);

      expect(
        find.text('Thank you for choosing our catering service!'),
        findsOneWidget,
      );

      expect(find.text('Aug 11, 2026'), findsOneWidget);

      expect(find.bySemanticsLabel('5 out of 5 stars'), findsOneWidget);
    });

    testWidgets('does not render provider response when no reply exists', (
      tester,
    ) async {
      await tester.pumpWidget(
        _app(
          data: {
            'customerFirstName': 'Ana',
            'customerLastName': 'Reyes',
            'rating': 4,
            'comment': 'Very good experience.',
            'createdAt': Timestamp.fromDate(DateTime(2026, 8, 12)),
            'providerReply': null,
            'providerReplyAt': null,
          },
        ),
      );

      expect(find.text('Ana Reyes'), findsOneWidget);

      expect(find.text('Very good experience.'), findsOneWidget);

      expect(find.text('Provider response'), findsNothing);

      expect(find.bySemanticsLabel('4 out of 5 stars'), findsOneWidget);
    });

    testWidgets('falls back safely when customer identity is missing', (
      tester,
    ) async {
      await tester.pumpWidget(
        _app(
          data: {
            'customerFirstName': '',
            'customerLastName': '',
            'rating': 3,
            'comment': 'Good overall.',
          },
        ),
      );

      expect(find.text('Customer'), findsOneWidget);

      expect(find.text('F'), findsOneWidget);

      expect(find.bySemanticsLabel('3 out of 5 stars'), findsOneWidget);
    });

    testWidgets('clamps invalid ratings to the supported range', (
      tester,
    ) async {
      await tester.pumpWidget(
        _app(
          data: {
            'customerFirstName': 'Test',
            'rating': 99,
            'comment': 'Rating test.',
          },
        ),
      );

      expect(find.bySemanticsLabel('5 out of 5 stars'), findsOneWidget);
    });

    testWidgets('remains usable with large text scaling', (tester) async {
      await tester.pumpWidget(
        _app(
          textScale: 2,
          data: {
            'customerFirstName': 'Gabriel',
            'customerLastName': 'Customer',
            'rating': 5,
            'comment':
                'The service was excellent and the entire team handled our event professionally.',
            'createdAt': Timestamp.fromDate(DateTime(2026, 8, 10)),
            'providerReply':
                'Thank you very much for your detailed feedback. We hope to serve you again.',
            'providerReplyAt': Timestamp.fromDate(DateTime(2026, 8, 11)),
          },
        ),
      );

      expect(tester.takeException(), isNull);

      expect(find.text('Gabriel Customer'), findsOneWidget);

      expect(find.text('Provider response'), findsOneWidget);
    });

    testWidgets(
      'renders reviewerName, trusted profile avatar with initials fallback, and Verified booking badge',
      (tester) async {
        await tester.pumpWidget(
          _app(
            textScale: 2,
            data: {
              'reviewerName': 'Maria Santos',
              'reviewerAvatarUrl':
                  'https://lh3.googleusercontent.com/a/maria-photo=s96-c',
              'isVerifiedBooking': true,
              'rating': 5,
              'comment': 'Warm team and punctual setup.',
              'createdAt': Timestamp.fromDate(DateTime(2026, 10, 22)),
            },
          ),
        );

        final image = tester.widget<Image>(find.byType(Image));
        expect(
          (image.image as NetworkImage).url,
          'https://lh3.googleusercontent.com/a/maria-photo=s96-c',
        );
        expect(find.text('Maria Santos'), findsOneWidget);
        expect(find.text('Verified booking'), findsOneWidget);
        expect(find.text('Oct 22, 2026'), findsOneWidget);

        await tester.pumpAndSettle();
        // When network image fails in tests, falls back cleanly to initials.
        expect(find.text('MS'), findsOneWidget);
        expect(tester.takeException(), isNull);
      },
    );

    test('trustedReviewAvatarUrl allows only known HTTPS avatar hosts', () {
      expect(
        trustedReviewAvatarUrl(
          'https://lh3.googleusercontent.com/a/sample=s96-c',
        ),
        'https://lh3.googleusercontent.com/a/sample=s96-c',
      );
      expect(
        trustedReviewAvatarUrl(
          'https://firebasestorage.googleapis.com/v0/b/feasta/o/users%2Fu1%2Fprofile%2Favatar.jpg?alt=media',
        ),
        'https://firebasestorage.googleapis.com/v0/b/feasta/o/users%2Fu1%2Fprofile%2Favatar.jpg?alt=media',
      );
      expect(
        trustedReviewAvatarUrl(
          'https://res.cloudinary.com/feasta/image/upload/v1/avatar.jpg',
        ),
        'https://res.cloudinary.com/feasta/image/upload/v1/avatar.jpg',
      );
      for (final bad in [
        null,
        '',
        'http://lh3.googleusercontent.com/a/sample',
        'javascript:alert(1)',
        'https://evil.example/pixel.png',
        'https://user:pass@res.cloudinary.com/a.jpg',
      ]) {
        expect(trustedReviewAvatarUrl(bad), isNull);
      }
    });
  });

  group('formatProviderReviewDate', () {
    test('formats Firestore timestamps consistently', () {
      final result = formatProviderReviewDate(
        Timestamp.fromDate(DateTime(2026, 8, 16)),
      );

      expect(result, 'Aug 16, 2026');
    });

    test('returns empty text for unsupported values', () {
      expect(formatProviderReviewDate(null), '');

      expect(formatProviderReviewDate('2026-08-16'), '');
    });
  });
}

Widget _app({required Map<String, dynamic> data, double textScale = 1}) {
  return MaterialApp(
    home: MediaQuery(
      data: MediaQueryData(textScaler: TextScaler.linear(textScale)),
      child: Scaffold(
        body: SingleChildScrollView(
          padding: const EdgeInsets.all(16),
          child: ProviderReviewCard(data: data),
        ),
      ),
    ),
  );
}
