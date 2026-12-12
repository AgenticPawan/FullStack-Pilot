// EVAL SAMPLE APP — users.component.ts
// SEEDED DEFECT #9:  innerHTML = XSS sink (detected by dangerous-patterns no-innerhtml)
// SEEDED DEFECT #10: subscribe() without unsubscribe (memory leak — antipattern-guard)
import { Component, OnInit, ElementRef, ViewChild } from '@angular/core';
import { HttpClient } from '@angular/common/http';

interface User {
  id: number;
  email: string;
  displayName: string;
}

@Component({
  selector: 'app-users',
  templateUrl: './users.component.html',
  standalone: true,
})
export class UsersComponent implements OnInit {
  users: User[] = [];

  @ViewChild('displayNameEl') displayNameEl!: ElementRef;

  constructor(private http: HttpClient) {}

  ngOnInit(): void {
    // DEFECT #10: subscribe without storing the Subscription and unsubscribing in ngOnDestroy
    // Correct: use takeUntilDestroyed() or async pipe
    this.http.get<User[]>('/api/users').subscribe(users => {
      this.users = users;
    });
  }

  renderDisplayName(user: User): void {
    // DEFECT #9: direct innerHTML assignment — XSS sink if displayName contains script tags
    // Correct: use Angular's {{ user.displayName }} interpolation or [textContent] binding
    this.displayNameEl.nativeElement.innerHTML = user.displayName;
  }
}
