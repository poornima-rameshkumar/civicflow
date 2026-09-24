import 'package:flutter/material.dart';
void main() => runApp(const CivicFlowApp());
class CivicFlowApp extends StatelessWidget { const CivicFlowApp({super.key}); @override Widget build(BuildContext context) => MaterialApp(title:'CivicFlow AI', home:Scaffold(appBar:AppBar(title:const Text('CivicFlow AI')), body:const Center(child:Text('Mobile client scaffold — web MVP is ready for the hackathon demo.')))); }
