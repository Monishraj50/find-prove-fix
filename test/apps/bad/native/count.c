int __stack_chk_guard=1; int count(int a){char b[64]; for(int i=0;i<64;i++)b[i]=a; return b[a&63];}
