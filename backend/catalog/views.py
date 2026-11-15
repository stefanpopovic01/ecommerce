from django.shortcuts import render
from rest_framework.views import APIView
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from .models import Category



class CategoryTreeView(APIView):
    permission_classes = [AllowAny]

    def get(self, request):

        rows = list(Category.objects.values("id", "name", "slug", "parent_id"))
        nodes = {}

        for r in rows:
            nodes[r['id']] = {
                'id': r['id'],
                'name': r['name'],
                'slug': r['slug'],
                'children': [],
            }

        roots = []
        for r in rows:
            node = nodes[r['id']]
            if r['parent_id'] is None:
                roots.append(node)
            else:
                nodes[r['parent_id']]['children'].append(node)

        return Response(roots)
